// Primeiro uso do modo escritório (U1: M1, M2, S1). Só aparece com o modo ligado e sem a pessoa gravada: pergunta o
// nome (sugere o usuário do Windows) e a pasta base (sugere a do escritório), e o motor cria a pasta da pessoa e a põe
// na lista. A tela só manda texto; o caminho é montado e conferido no processo principal. O app não bloqueia nada:
// "Depois" esconde a pergunta até o modo ser desligado e ligado de novo, ou o app reabrir.
import { FolderCheck, LoaderCircle, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { EstadoDaPessoa } from '@shared/escritorio'
import { LIMITE_DO_NOME_DA_PESSOA, motivoParaRecusarNome } from '@shared/nomeDaPessoa'
import { mensagemDeErro, useOrq } from '../estado'

const LIMITE_DA_PASTA_BASE = 200

/** `<pasta base>\<nome>`, só para mostrar; o motor monta o de verdade. */
const caminhoDaPessoa = (base: string, nome: string): string => `${base.trim().replace(/[\\/]+$/, '')}\\${nome}`

export function PrimeiroUso({ pessoa }: { pessoa: EstadoDaPessoa }) {
  const { avisar } = useOrq()
  const [depois, setDepois] = useState(false)
  const [nome, setNome] = useState(pessoa.nomeSugerido)
  const [base, setBase] = useState(pessoa.pastaBase)
  const [motivo, setMotivo] = useState<string | null>(null)
  /** A pasta da pessoa já existe: falta o "É sua?" (S1). */
  const [existe, setExiste] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    if (depois) return
    const fechar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (existe) setExiste(null)
      else setDepois(true)
    }
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [depois, existe])

  if (depois) return null

  const limpo = nome.trim()
  const motivoDoNome = limpo ? motivoParaRecusarNome(limpo) : null

  async function confirmar(confirmado: boolean) {
    if (ocupado) return
    setOcupado(true)
    setMotivo(null)
    try {
      const r = await window.orq.definirPessoa(limpo, base.trim(), confirmado)
      if (r.confirmar === 'pasta-existe') {
        setExiste(caminhoDaPessoa(base, limpo))
        return
      }
      setExiste(null)
      if (!r.ok) {
        setMotivo(r.motivo ?? 'Não foi possível criar a pasta.')
        return
      }
      // O retrato novo já vem sem o primeiro uso: o diálogo some sozinho.
      avisar(r.aviso ? `A pasta de ${limpo} está pronta e na lista de projetos. ${r.aviso}` : `A pasta de ${limpo} está pronta e na lista de projetos.`, r.aviso ? 'atencao' : 'ok')
    } catch (erro) {
      setMotivo(mensagemDeErro(erro))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="veu">
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="titulo-primeiro-uso">
        <header>
          <h2 id="titulo-primeiro-uso">Quem usa este PC?</h2>
          <button type="button" className="botao fantasma icone" onClick={() => setDepois(true)} aria-label="Responder depois">
            <X size={16} />
          </button>
        </header>
        <div className="corpo">
          <p className="dica">
            No modo escritório cada pessoa trabalha numa pasta própria. O Houdini cria a pasta com o seu nome dentro da pasta base e a põe na lista de projetos.
            Nada é apagado e nenhum git é criado.
          </p>
          <div className="campo">
            <label className="rotulo" htmlFor="primeiro-uso-nome">
              Seu nome
            </label>
            <input
              id="primeiro-uso-nome"
              type="text"
              value={nome}
              maxLength={LIMITE_DO_NOME_DA_PESSOA}
              autoFocus
              disabled={ocupado || existe !== null}
              onChange={(e) => {
                setNome(e.target.value)
                setMotivo(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && limpo && !motivoDoNome) void confirmar(false)
              }}
            />
            {motivoDoNome && <span className="erro-do-campo">{motivoDoNome}</span>}
          </div>
          <div className="campo">
            <label className="rotulo" htmlFor="primeiro-uso-base">
              Pasta base
            </label>
            <input
              id="primeiro-uso-base"
              type="text"
              className="mono"
              value={base}
              maxLength={LIMITE_DA_PASTA_BASE}
              disabled={ocupado || existe !== null}
              onChange={(e) => {
                setBase(e.target.value)
                setMotivo(null)
              }}
            />
            {limpo && !motivoDoNome && (
              <span className="dica">
                Sua pasta: <span className="mono">{caminhoDaPessoa(base, limpo)}</span>
              </span>
            )}
          </div>
          {motivo && (
            <p className="erro-do-campo" role="alert">
              Não criei a pasta: {motivo}.
            </p>
          )}
          {existe && (
            <div className="cartao atencao" role="alertdialog" aria-labelledby="titulo-pasta-existe">
              <p id="titulo-pasta-existe">
                Esta pasta já existe: <span className="mono">{existe}</span>. É sua? Se for de outra pessoa com o mesmo nome, volte e escolha outro nome.
              </p>
              <div className="linha-acoes">
                <button type="button" className="botao atencao pequeno" onClick={() => void confirmar(true)} disabled={ocupado}>
                  {ocupado && <LoaderCircle size={13} className="girando" aria-hidden />}
                  Sim, é minha
                </button>
                <button type="button" className="botao fantasma pequeno" onClick={() => setExiste(null)} disabled={ocupado}>
                  Não, voltar ao nome
                </button>
              </div>
            </div>
          )}
        </div>
        <footer>
          <button type="button" className="botao fantasma" onClick={() => setDepois(true)} disabled={ocupado}>
            Depois
          </button>
          <button type="button" className="botao primario" onClick={() => void confirmar(false)} disabled={ocupado || existe !== null || !limpo || Boolean(motivoDoNome) || !base.trim()}>
            {ocupado && existe === null ? <LoaderCircle size={14} className="girando" aria-hidden /> : <FolderCheck size={14} aria-hidden />}
            Criar minha pasta
          </button>
        </footer>
      </div>
    </div>
  )
}
