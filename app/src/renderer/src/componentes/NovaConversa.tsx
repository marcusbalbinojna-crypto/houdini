// Nova conversa em qualquer projeto (M5): escolhe o projeto, o modo de gasto (MODOS_DE_GASTO), liga ou não o Modo
// OpenCode e escreve o pedido (com anexos, como no Compositor); o motor abre o orquestrador com a skill orq.
// Aberta pelo kanban (Decisão 122), começa com o projeto travado e o pedido do cartão; o resto é igual.
import { FolderPlus, LoaderCircle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { FRASE_DA_CHAVE } from '@shared/computer'
import { GASTO_INICIAL, type Gasto } from '@shared/gasto'
import { mensagemDeErro, useOrq } from '../estado'
import { SwitchDoComputer } from './AcoesNoComputador'
import { BotaoDeAnexar, ChipsDeAnexos, useAnexos } from './Anexos'
import { ChipDeCota } from './Cota'
import { ResumoDoPerfil, SeletorDeGasto } from './Gasto'
import { ResumoDoModoOpencode, ResumoDoOrquestradorNoOpencode, SwitchDoOpencode, SwitchDoOrquestradorNoOpencode } from './ModoOpencode'
import { useAdicionarPasta } from './Projetos'

export function NovaConversa() {
  const { estado, nav, irPara, avisar, abrirNovaConversa, novaConversaInicio } = useOrq()
  // O início desta abertura, guardado na montagem: a janela monta a cada abertura.
  const [inicio] = useState(() => novaConversaInicio ?? {})
  const travado = Boolean(inicio.projetoId)
  const projetos = estado?.projetos ?? []
  const daSessao = estado?.sessoes.find((s) => s.id === nav.sessao)?.projetoId
  const sugerido = projetos.find((p) => p.id === daSessao && p.pastaExiste)?.id ?? projetos.find((p) => p.pastaExiste)?.id ?? projetos[0]?.id ?? ''
  const [projeto, setProjeto] = useState(inicio.projetoId ?? sugerido)
  const [adicionarPasta, adicionando] = useAdicionarPasta()
  const escolhido = projetos.find((p) => p.id === projeto)
  const [pedido, setPedido] = useState(inicio.pedido ?? '')
  const { anexos, juntar, tirar, colar, arrastando, soltura } = useAnexos()
  const [enviando, setEnviando] = useState(false)
  // A janela monta a cada abertura: começa sempre no Padrão, sem lembrar a última escolha (D-008).
  const [gasto, setGasto] = useState<Gasto>(GASTO_INICIAL)
  // Pelo Orca a conversa abre sem modo (Decisão 82): nem seletor, nem gasto na chamada.
  const comModo = Boolean(estado?.terminaisDoApp)
  // Modo OpenCode: começa desligado a cada abertura, como o gasto; some sem o opencode instalado (e pelo Orca).
  const [opencode, setOpencode] = useState(false)
  const comOpencode = comModo && estado?.opencodeInstalado === true
  // Orquestrador no OpenCode (ensaio fechado): interruptor separado do Modo OpenCode, nas mesmas condições.
  const [orquestradorOpencode, setOrquestradorOpencode] = useState(false)
  // Computer use (C1): desligado a cada abertura; só nos terminais do app e com a central no ar. Desabilitado sem node
  // ou com a instalação alterada (o motivo vem do processo principal) e no Modo OpenCode (R10: só no Claude Code).
  const [computerUse, setComputerUse] = useState(false)
  const comComputer = comModo && Boolean(estado?.computer)
  const computerBloqueado = !comComputer
    ? null
    : (estado?.computer?.indisponivel ?? (comOpencode && (opencode || orquestradorOpencode) ? 'O computer use só abre no Claude Code; desligue o Modo OpenCode.' : null))
  const computerLigado = comComputer && computerUse && !computerBloqueado
  // Um print sozinho já é pedido: o orquestrador lê a imagem.
  const temPedido = Boolean(pedido.trim()) || anexos.length > 0
  const campo = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    campo.current?.focus()
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') abrirNovaConversa(false)
    }
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [abrirNovaConversa])

  // Com os terminais do app no ar, a conversa abre no app (M2): o Orca não precisa estar aberto.
  const bloqueio = !estado
    ? 'Carregando…'
    : !estado.terminaisDoApp && !estado.orca.aberto
      ? 'O Orca não está aberto.'
      : !projetos.length
        ? 'Adicione a pasta de um projeto para começar.'
        : travado && !escolhido
          ? 'O projeto do kanban saiu da lista de projetos.'
          : escolhido && !escolhido.pastaExiste
          ? `A pasta deste projeto não foi encontrada (${escolhido.caminho}). Ela foi renomeada, apagada ou está num disco desligado.`
          : estado.skill.estado !== 'ok'
            ? (estado.skill.aviso ?? 'A skill orq precisa ser instalada.')
            : null

  async function abrir() {
    if (!temPedido || !projeto || bloqueio || enviando) return
    setEnviando(true)
    try {
      const { conversa, sessao } = await window.orq.novaConversa(
        projeto,
        pedido,
        anexos,
        comModo ? gasto : undefined,
        comOpencode ? opencode : undefined,
        comOpencode && orquestradorOpencode ? true : undefined,
        computerLigado ? true : undefined
      )
      const nome = projetos.find((p) => p.id === projeto)?.nome ?? 'o projeto'
      // A conversa já abriu: quem pediu (o cartão do kanban) guarda o id antes de a janela fechar e a tela mudar.
      try {
        inicio.aoAbrir?.(conversa)
      } catch (erro) {
        avisar(`Conversa ${conversa} aberta, mas o cartão não guardou: ${mensagemDeErro(erro)}`, 'erro')
      }
      abrirNovaConversa(false)
      if (sessao) irPara({ tela: 'conversas', sessao })
      else avisar(`Conversa ${conversa} aberta em ${nome}. Ela aparece na lista em instantes.`, 'ok')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && abrirNovaConversa(false)}>
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="titulo-nova">
        <header>
          <h2 id="titulo-nova">Nova conversa</h2>
          <button type="button" className="botao fantasma icone" onClick={() => abrirNovaConversa(false)} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          <div className="campo">
            <label className="rotulo" htmlFor="nova-projeto">
              Projeto
            </label>
            <div className="linha-projeto">
              <select
                id="nova-projeto"
                value={projeto}
                onChange={(e) => setProjeto(e.target.value)}
                disabled={travado}
                title={travado ? 'Projeto do kanban' : undefined}
              >
                {projetos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.pastaExiste ? p.nome : `${p.nome} (pasta não encontrada)`}
                  </option>
                ))}
              </select>
              {!travado && (
                <button
                  type="button"
                  className="botao"
                  onClick={() => void adicionarPasta().then((novo) => novo && setProjeto(novo.id))}
                  disabled={adicionando}
                  title="Escolher uma pasta no Windows e incluí-la na lista de projetos"
                >
                  {adicionando ? <LoaderCircle size={14} className="girando" aria-hidden /> : <FolderPlus size={14} aria-hidden />}
                  Adicionar pasta…
                </button>
              )}
            </div>
            {travado && <span className="dica">Projeto do kanban.</span>}
            {escolhido && escolhido.pastaExiste && !escolhido.git && <span className="dica">Esta pasta não é um repositório git: workers com worktree não abrem nela.</span>}
          </div>
          <div className="campo">
            <span className="rotulo" id="rotulo-gasto">
              Modo de gasto
            </span>
            {comModo ? (
              <>
                <div className="linha-gasto">
                  <SeletorDeGasto valor={gasto} mudar={setGasto} desativado={enviando} />
                  {comOpencode && <SwitchDoOpencode ligado={opencode} mudar={setOpencode} desativado={enviando} />}
                  {comOpencode && <SwitchDoOrquestradorNoOpencode ligado={orquestradorOpencode} mudar={setOrquestradorOpencode} desativado={enviando} />}
                  {/* A cota que o modo vai gastar, igual à da faixa de baixo (D-006, Decisão 84). */}
                  <span className="cota-da-janela">
                    <ChipDeCota provedor="claude" nome="Claude" />
                    <ChipDeCota provedor="codex" nome="Codex" />
                    <ChipDeCota provedor="agy" nome="Antigravity" />
                  </span>
                </div>
                {/* Com o Modo OpenCode, o perfil do gasto vale só para o orquestrador: os workers são os da tabela. Com os dois
                    interruptores, o gasto não decide modelo nenhum, e o perfil não aparece. */}
                {!(comOpencode && opencode && orquestradorOpencode) && <ResumoDoPerfil gasto={gasto} soOrquestrador={comOpencode && opencode} />}
                {comOpencode && opencode && <ResumoDoModoOpencode />}
                {comOpencode && orquestradorOpencode && <ResumoDoOrquestradorNoOpencode />}
              </>
            ) : (
              <span className="dica">Pelo Orca a conversa abre sem modo de gasto.</span>
            )}
          </div>
          {comComputer && (
            <div className="campo campo-computer">
              <SwitchDoComputer ligado={computerLigado} mudar={setComputerUse} desativado={enviando || Boolean(computerBloqueado)} />
              <span className="dica">{computerBloqueado ?? FRASE_DA_CHAVE}</span>
            </div>
          )}
          <div className="campo" {...soltura()}>
            <label className="rotulo" htmlFor="nova-pedido">
              Pedido
            </label>
            <textarea
              id="nova-pedido"
              ref={campo}
              value={pedido}
              onChange={(e) => setPedido(e.target.value)}
              onPaste={(e) => void colar(e)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void abrir()
              }}
              placeholder="O que você quer que seja feito? O orquestrador lê, devolve o entendimento e espera a sua confirmação antes de começar."
              maxLength={20000}
              style={arrastando ? { borderColor: 'var(--orq)' } : undefined}
            />
            <ChipsDeAnexos anexos={anexos} tirar={tirar} style={{ padding: 0 }} />
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <BotaoDeAnexar juntar={juntar} />
              {/* O detalhe técnico (onde fica a cópia, onde o orquestrador abre) vai para a dica do passar o mouse. */}
              <span
                className="dica"
                title={`O pedido e as cópias dos anexos ficam em .claude/orq/conversas do projeto. O orquestrador abre ${estado?.terminaisDoApp ? 'num terminal do app' : 'no Orca'} com a skill orq.`}
              >
                Cole um print (Ctrl+V), arraste ou escolha arquivos para anexar.
              </span>
            </div>
          </div>
        </div>
        <footer>
          {bloqueio && <span className="motivo" style={{ marginRight: 'auto' }}>{bloqueio}</span>}
          <button type="button" className="botao fantasma" onClick={() => abrirNovaConversa(false)}>
            Cancelar
          </button>
          <button type="button" className="botao primario" onClick={() => void abrir()} disabled={!temPedido || !projeto || Boolean(bloqueio) || enviando}>
            {enviando && <LoaderCircle size={14} className="girando" aria-hidden />}
            Abrir conversa
            <kbd className="mono" style={{ opacity: 0.6, fontSize: 11 }}>
              Ctrl+Enter
            </kbd>
          </button>
        </footer>
      </div>
    </div>
  )
}
