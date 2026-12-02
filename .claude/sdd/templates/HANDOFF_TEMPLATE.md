# HANDOFF: {TAREFA} → {codex | antigravity}

> Delegação de trabalho à frota de IA. Um handoff é um contrato de execução:
> tudo que o worker precisa está aqui, porque ele não tem as memórias do projeto.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Tarefa** | {nome curto} |
| **Worker** | {codex exec \| antigravity (agy)} |
| **Origem** | {DESIGN, SLICE ou pedido direto que gerou esta delegação} |
| **Data** | {YYYY-MM-DD} |
| **Worktree** | {caminho da worktree isolada; NUNCA a working tree principal} |
| **Status** | Aberto / Em execução / Integrado / Descartado |

Antes de despachar: confira a mecânica de comandos, isolamento e gate de
integração do seu orquestrador (no Houdini, a skill `orq`).

---

## Objetivo

{Uma ou duas frases. O que o worker deve entregar, não como.}

## Critério de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-1 | {estado} | {ação} | {resultado verificável} |

## Contexto que o worker não tem

{O que só as memórias do projeto sabem e é indispensável aqui. Exemplos do tipo
de fato que costuma faltar: em qual repo o typecheck real é
`npx tsc -p tsconfig.app.json --noEmit`; em que pasta mora o DDL; deploy do back
antes do front; a suíte E2E roda em banco REAL. A fonte desses fatos é
`kb/project-stack/quick-reference.md`. Copie os fatos relevantes, não
aponte para as memórias.}

## Manifesto

| # | Arquivo | Ação | Observação |
|---|---------|------|------------|
| 1 | `{caminho}` | Create/Modify | {limite do que pode mudar} |

**Fora do escopo:** {arquivos e áreas que o worker NÃO deve tocar}

## Restrições

- Trabalhar SOMENTE na worktree indicada; nunca na working tree principal.
- Sem push; sem commit fora da worktree; sem instalar dependências novas sem avisar.
- {restrições específicas da tarefa}

---

## Gate de integração (preenchido por quem integra, nunca pelo worker)

| Check | Resultado |
|-------|-----------|
| Diff revisado linha a linha | ✅ / ❌ |
| Typecheck no repo de destino | ✅ / ❌ (cole a saída) |
| Testes da área | ✅ / ❌ / não coberta |
| Fora-do-escopo respeitado | ✅ / ❌ |

## Desfecho

{O que foi integrado, o que foi descartado e por quê. Um handoff sem desfecho
registrado é trabalho perdido: preencha antes de arquivar.}
