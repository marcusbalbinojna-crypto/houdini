// Projetos do app (Decisões 23 a 25): a lista própria, com a pasta de cada um. Adicionar abre o seletor do Windows
// no processo de fundo; remover tira só da lista, sem apagar nada no disco nem no Orca. No modo escritório, "Novo
// projeto" cria uma pasta dentro da pasta da pessoa (M4).
import { Check, ChevronRight, EyeOff, FolderPlus, FolderX, ImagePlus, LoaderCircle, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { LIMITE_DO_NOME_DA_PESSOA, motivoParaRecusarNome } from '@shared/nomeDaPessoa'
import type { ProjetoNaTela } from '@shared/protocolo'
import { SKILLS_DESLIGADAS_POR_PADRAO } from '@shared/skillsDoProjeto'
import { mensagemDeErro, useOrq } from '../estado'
import { LogoDoProjeto } from './LogoDoProjeto'

const LIMITE_DO_NOME = 80

/** "Adicionar pasta…": usado aqui e na Nova conversa. Devolve o projeto novo, ou nulo (cancelado ou recusado). */
export function useAdicionarPasta(): [() => Promise<ProjetoNaTela | null>, boolean] {
  const { avisar } = useOrq()
  const [adicionando, setAdicionando] = useState(false)
  async function adicionar(): Promise<ProjetoNaTela | null> {
    if (adicionando) return null
    setAdicionando(true)
    try {
      const r = await window.orq.adicionarProjeto()
      if (!r.ok) {
        if (r.motivo) avisar(`Não adicionei a pasta: ${r.motivo}.`, 'erro')
        return null
      }
      avisar(r.aviso ? `${r.projeto?.nome} entrou na lista. ${r.aviso}` : `${r.projeto?.nome} entrou na lista.`, r.aviso ? 'atencao' : 'ok')
      return r.projeto ?? null
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
      return null
    } finally {
      setAdicionando(false)
    }
  }
  return [adicionar, adicionando]
}

type Remocao = { id: string; nome: string; tasks: number | null }

/**
 * "Novo projeto" do modo escritório (M4, M5): o nome vira `<pasta da pessoa>\<nome>`, criada sem git e posta na lista.
 * A regra do nome é a mesma da pessoa; o motor confere de novo e recusa nome que já existe na pasta.
 */
function NovoProjeto({ pastaDaPessoa, aoFechar }: { pastaDaPessoa: string; aoFechar(): void }) {
  const { avisar } = useOrq()
  const [nome, setNome] = useState('')
  const [motivo, setMotivo] = useState<string | null>(null)
  const [criando, setCriando] = useState(false)
  const limpo = nome.trim()
  const motivoDoNome = limpo ? motivoParaRecusarNome(limpo) : null
  async function criar() {
    if (criando || !limpo || motivoDoNome) return
    setCriando(true)
    setMotivo(null)
    try {
      const r = await window.orq.novoProjeto(limpo)
      if (!r.ok) {
        setMotivo(r.motivo ?? 'Não foi possível criar a pasta.')
        return
      }
      avisar(r.aviso ? `${r.projeto?.nome ?? limpo} entrou na lista. ${r.aviso}` : `${r.projeto?.nome ?? limpo} entrou na lista.`, r.aviso ? 'atencao' : 'ok')
      aoFechar()
    } catch (erro) {
      setMotivo(mensagemDeErro(erro))
    } finally {
      setCriando(false)
    }
  }
  return (
    <div className="cartao novo-projeto" role="group" aria-labelledby="titulo-novo-projeto">
      <div className="campo">
        <label className="rotulo" id="titulo-novo-projeto" htmlFor="novo-projeto-nome">
          Novo projeto em <span className="mono">{pastaDaPessoa}</span>
        </label>
        <input
          id="novo-projeto-nome"
          type="text"
          value={nome}
          maxLength={LIMITE_DO_NOME_DA_PESSOA}
          autoFocus
          placeholder="Nome da pasta do projeto"
          onChange={(e) => {
            setNome(e.target.value)
            setMotivo(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void criar()
          }}
        />
        {(motivoDoNome || motivo) && <span className="erro-do-campo">{motivoDoNome ?? `Não criei a pasta: ${motivo}.`}</span>}
      </div>
      <div className="linha-acoes">
        <button type="button" className="botao primario pequeno" onClick={() => void criar()} disabled={criando || !limpo || Boolean(motivoDoNome)}>
          {criando && <LoaderCircle size={13} className="girando" aria-hidden />}
          Criar pasta e adicionar
        </button>
        <button type="button" className="botao fantasma pequeno" onClick={aoFechar} disabled={criando}>
          Cancelar
        </button>
      </div>
    </div>
  )
}

/**
 * Skills que o app desliga por padrão (P-4), com liga/desliga por projeto. A liberada aparece nas sessões do app deste
 * projeto; as outras ficam escondidas. Grava a cada clique; vale para as sessões abertas ou retomadas depois.
 */
function SkillsDoProjeto({ projeto, ocupado, aoLiberar }: { projeto: ProjetoNaTela; ocupado: boolean; aoLiberar(skill: string, liberada: boolean): void }) {
  const [aberto, setAberto] = useState(false)
  const corpo = `${useId()}-skills`
  const liberadas = projeto.skillsLiberadas ?? []
  const total = SKILLS_DESLIGADAS_POR_PADRAO.length
  return (
    <div className="projeto-skills">
      <button type="button" className="projeto-skills-alternar" aria-expanded={aberto} aria-controls={corpo} onClick={() => setAberto(!aberto)}>
        <ChevronRight size={12} aria-hidden />
        Skills: {liberadas.length} de {total} {liberadas.length === 1 ? 'liberada' : 'liberadas'}
      </button>
      <div id={corpo} className="projeto-skills-corpo" hidden={!aberto}>
        <p className="dica">Liberada neste projeto: a skill aparece nas sessões do app abertas nele. As outras desta lista ficam escondidas nessas sessões. Vale para as sessões abertas ou retomadas depois.</p>
        <div className="lista-skills">
          {SKILLS_DESLIGADAS_POR_PADRAO.map((skill) => {
            const liberada = liberadas.includes(skill)
            return (
              <button
                key={skill}
                type="button"
                role="switch"
                aria-checked={liberada}
                className="skill-chave"
                disabled={ocupado}
                title={liberada ? 'Liberada neste projeto. Clique para esconder.' : 'Escondida neste projeto. Clique para liberar.'}
                onClick={() => aoLiberar(skill, !liberada)}
              >
                {liberada ? <Check size={11} aria-hidden /> : <EyeOff size={11} aria-hidden />}
                {skill}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** De onde vem o logo que aparece, dito ao passar o mouse sobre ele. */
function origemDoLogo(projeto: ProjetoNaTela): string {
  if (projeto.origemDoLogo === 'escolhido') return 'Logo: a imagem escolhida para este projeto.'
  const aviso = projeto.logoEscolhido ? 'A imagem escolhida não foi encontrada. ' : ''
  if (projeto.origemDoLogo === 'repositorio') return `${aviso}Logo: achado no repositório do projeto.`
  return `${aviso}Sem logo no repositório: aparecem as iniciais.`
}

type PropsDaLinha = {
  projeto: ProjetoNaTela
  ocupado: boolean
  aoRenomear(nome: string): Promise<boolean>
  aoRemover(): void
  aoLiberar(skill: string, liberada: boolean): void
  aoEscolherLogo(): void
  aoLogoAutomatico(): void
}

function LinhaDoProjeto({ projeto, ocupado, aoRenomear, aoRemover, aoLiberar, aoEscolherLogo, aoLogoAutomatico }: PropsDaLinha) {
  const [nome, setNome] = useState<string | null>(null)
  async function salvar() {
    if (nome === null) return
    if (nome.trim() === projeto.nome || (await aoRenomear(nome))) setNome(null)
  }
  return (
    <li className={`projeto-linha${projeto.pastaExiste ? '' : ' sem-pasta'}`}>
      <span className="projeto-logo" title={origemDoLogo(projeto)}>
        <LogoDoProjeto projeto={projeto} tamanho="medio" />
      </span>
      <div className="projeto-info">
        {nome === null ? (
          <span className="projeto-nome">{projeto.nome}</span>
        ) : (
          <input
            className="projeto-nome-campo"
            value={nome}
            maxLength={LIMITE_DO_NOME}
            autoFocus
            aria-label={`Novo nome de ${projeto.nome}`}
            onChange={(e) => setNome(e.target.value.replace(/[\r\n\t]/g, ' '))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void salvar()
              if (e.key === 'Escape') {
                e.stopPropagation()
                setNome(null)
              }
            }}
          />
        )}
        <span className="projeto-caminho mono" title={projeto.caminho}>
          {projeto.caminho}
        </span>
        <span className="projeto-marcas">
          <span className="etiqueta">{projeto.origem === 'orca' ? 'veio do Orca' : 'adicionado no app'}</span>
          {!projeto.pastaExiste && (
            <span className="etiqueta erro">
              <FolderX size={11} aria-hidden /> pasta não encontrada
            </span>
          )}
          {projeto.pastaExiste && !projeto.git && (
            <span className="etiqueta atencao" title="Conversas abrem nesta pasta; workers com worktree não.">
              sem git
            </span>
          )}
        </span>
        <span className="projeto-logo-acoes">
          <button type="button" className="botao fantasma pequeno" onClick={aoEscolherLogo} disabled={ocupado} title="Escolher uma imagem png, jpg, svg, ico ou webp de até 256 KB">
            <ImagePlus size={13} aria-hidden />
            Escolher imagem
          </button>
          {projeto.logoEscolhido && (
            <button type="button" className="botao fantasma pequeno" onClick={aoLogoAutomatico} disabled={ocupado} title="Esquecer a imagem escolhida e usar o logo do repositório, ou as iniciais">
              <RotateCcw size={13} aria-hidden />
              Voltar ao automático
            </button>
          )}
          {projeto.logoEscolhido && projeto.origemDoLogo !== 'escolhido' && <span className="dica">A imagem escolhida não foi encontrada; vale o automático.</span>}
        </span>
        <SkillsDoProjeto projeto={projeto} ocupado={ocupado} aoLiberar={aoLiberar} />
      </div>
      <div className="projeto-acoes">
        {nome === null ? (
          <button type="button" className="botao fantasma icone pequeno" onClick={() => setNome(projeto.nome)} disabled={ocupado} aria-label={`Renomear ${projeto.nome}`} title="Renomear">
            <Pencil size={13} />
          </button>
        ) : (
          <>
            <button type="button" className="botao fantasma icone pequeno" onClick={() => void salvar()} disabled={ocupado || !nome.trim()} aria-label="Salvar o nome" title="Salvar">
              <Check size={13} />
            </button>
            <button type="button" className="botao fantasma icone pequeno" onClick={() => setNome(null)} aria-label="Cancelar" title="Cancelar">
              <X size={13} />
            </button>
          </>
        )}
        <button type="button" className="botao fantasma icone pequeno" onClick={aoRemover} disabled={ocupado} aria-label={`Remover ${projeto.nome} da lista`} title="Remover da lista">
          <Trash2 size={13} />
        </button>
      </div>
    </li>
  )
}

export function Projetos() {
  const { estado, avisar, abrirProjetos } = useOrq()
  const projetos = estado?.projetos ?? []
  const [adicionar, adicionando] = useAdicionarPasta()
  const [remocao, setRemocao] = useState<Remocao | null>(null)
  const [ocupado, setOcupado] = useState(false)
  /** Só no modo escritório, com a pasta da pessoa gravada. */
  const pastaDaPessoa = estado?.escritorio?.pessoa.pastaDaPessoa ?? null
  const [novoAberto, setNovoAberto] = useState(false)

  useEffect(() => {
    const fechar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (remocao) setRemocao(null)
      else if (novoAberto) setNovoAberto(false)
      else abrirProjetos(false)
    }
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [abrirProjetos, remocao, novoAberto])

  async function renomear(projeto: ProjetoNaTela, nome: string): Promise<boolean> {
    setOcupado(true)
    try {
      const r = await window.orq.renomearProjeto(projeto.id, nome.trim())
      if (!r.ok) avisar(r.motivo ?? 'Não foi possível renomear.', 'erro')
      else if (r.aviso) avisar(r.aviso, 'atencao')
      return r.ok
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
      return false
    } finally {
      setOcupado(false)
    }
  }

  /** Liga/desliga de uma skill no projeto: grava na hora; a lista volta pelo estado do motor. */
  async function liberar(projeto: ProjetoNaTela, skill: string, liberada: boolean) {
    setOcupado(true)
    try {
      const r = await window.orq.liberarSkill(projeto.id, skill, liberada)
      if (!r.ok) avisar(r.motivo ?? 'Não foi possível gravar a skill.', 'erro')
      else if (r.aviso) avisar(r.aviso, 'atencao')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }

  /** Logo do projeto: escolher abre o seletor de imagem no processo de fundo; automático esquece a escolhida. */
  async function trocarLogo(projeto: ProjetoNaTela, automatico: boolean) {
    setOcupado(true)
    try {
      const r = automatico ? await window.orq.logoAutomatico(projeto.id) : await window.orq.escolherLogo(projeto.id)
      if (!r.ok) {
        if (r.motivo) avisar(`Não troquei o logo: ${r.motivo}.`, 'erro')
      } else if (r.aviso) avisar(r.aviso, 'atencao')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }

  /** Primeiro clique: pergunta. Confirmado: o motor recusa (terminal vivo) ou pede a confirmação das tasks (P6). */
  async function remover(alvo: Remocao, confirmado: boolean) {
    setOcupado(true)
    try {
      const r = await window.orq.removerProjeto(alvo.id, confirmado)
      if (r.confirmar) {
        setRemocao({ ...alvo, tasks: r.confirmar.tasks })
        return
      }
      setRemocao(null)
      if (!r.ok) avisar(r.motivo ?? 'Não foi possível remover.', 'erro')
      else avisar(r.aviso ?? `${alvo.nome} saiu da lista. Nada foi apagado no disco nem no Orca.`, r.aviso ? 'atencao' : 'ok')
    } catch (erro) {
      avisar(mensagemDeErro(erro), 'erro')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && abrirProjetos(false)}>
      <div className="dialogo largo" role="dialog" aria-modal="true" aria-labelledby="titulo-projetos">
        <header>
          <h2 id="titulo-projetos">Projetos</h2>
          <button type="button" className="botao fantasma icone" onClick={() => abrirProjetos(false)} aria-label="Fechar">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          <p className="dica">
            A lista é do app e fica gravada nele, com o Orca aberto ou não. Projetos registrados no Orca entram sozinhos; remover tira só daqui.
          </p>
          {!projetos.length && <div className="vazio">Nenhum projeto. Adicione a pasta de um.</div>}
          <ul className="lista-projetos">
            {projetos.map((p) => (
              <LinhaDoProjeto
                key={p.id}
                projeto={p}
                ocupado={ocupado}
                aoRenomear={(nome) => renomear(p, nome)}
                aoRemover={() => setRemocao({ id: p.id, nome: p.nome, tasks: null })}
                aoLiberar={(skill, liberada) => void liberar(p, skill, liberada)}
                aoEscolherLogo={() => void trocarLogo(p, false)}
                aoLogoAutomatico={() => void trocarLogo(p, true)}
              />
            ))}
          </ul>
          {remocao && (
            <div className="cartao atencao confirmar-remocao" role="alertdialog" aria-labelledby="titulo-remocao">
              <p id="titulo-remocao">
                {remocao.tasks
                  ? `${remocao.nome} tem ${remocao.tasks === 1 ? '1 task não concluída' : `${remocao.tasks} tasks não concluídas`}. Removido da lista, ${remocao.tasks === 1 ? 'ela sai' : 'elas saem'} do Quadro; os arquivos em .claude/orq continuam no disco.`
                  : `Tirar ${remocao.nome} da lista do app? Nada é apagado no disco nem no Orca.`}
              </p>
              <div className="linha-acoes">
                <button type="button" className="botao atencao pequeno" onClick={() => void remover(remocao, remocao.tasks !== null)} disabled={ocupado}>
                  {ocupado && <LoaderCircle size={13} className="girando" aria-hidden />}
                  {remocao.tasks ? `Remover e tirar ${remocao.tasks === 1 ? 'a task' : `as ${remocao.tasks} tasks`} do Quadro` : 'Remover da lista'}
                </button>
                <button type="button" className="botao fantasma pequeno" onClick={() => setRemocao(null)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
          {pastaDaPessoa && novoAberto && <NovoProjeto pastaDaPessoa={pastaDaPessoa} aoFechar={() => setNovoAberto(false)} />}
        </div>
        <footer>
          {pastaDaPessoa && (
            <button type="button" className="botao" onClick={() => setNovoAberto(true)} disabled={novoAberto} title={`Criar uma pasta nova em ${pastaDaPessoa} e adicioná-la à lista`}>
              <Plus size={14} aria-hidden />
              Novo projeto
            </button>
          )}
          <button type="button" className="botao primario" onClick={() => void adicionar()} disabled={adicionando}>
            {adicionando ? <LoaderCircle size={14} className="girando" aria-hidden /> : <FolderPlus size={14} aria-hidden />}
            Adicionar pasta…
          </button>
        </footer>
      </div>
    </div>
  )
}
