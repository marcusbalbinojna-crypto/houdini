# SLICE: {EPIC} {N} - {nome curto da fatia}

> {Uma frase: o que esta fatia entrega}

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [{EPIC}](./BRAINSTORM_{EPIC}.md) |
| **Fatia** | {N} |
| **Data** | {YYYY-MM-DD} |
| **Repo / Camada** | {axion-hub \| axion-flow \| axion-rh} / {src/pages \| supabase/functions \| supabase/migrations \| n8n} |
| **Status** | Planejada / Construindo / Entregue |

Herdado do épico (não repetir aqui): usuários, restrições, fora de escopo.

---

## Objetivo

{Uma ou duas frases. O que muda para quem usa, não o que muda no código.}

## Teste de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-1 | {estado inicial} | {ação} | {resultado observável} |

Escreva de um jeito que possa falhar. "Funciona" não é teste.

---

## Manifesto

| # | Arquivo | Ação | Propósito | Agente | Depende de |
|---|---------|------|-----------|--------|------------|
| 1 | `{caminho}` | Create/Modify | {para quê} | @{agente} | - |
| 2 | `{caminho}` | Create/Modify | {para quê} | @{agente} | 1 |

**Total:** {N} arquivos

> Passou de ~5 arquivos ou apareceu decisão de arquitetura? Isso não é mais uma
> fatia. Pare e promova para `/define`.

## Decisões

{"Nenhuma" é a resposta esperada e comum. Se houver uma decisão de verdade, com
alternativa rejeitada, ela merece o caminho completo com ADR.}

---

## Log de construção

| # | Arquivo | Feito por | Desvio do manifesto |
|---|---------|-----------|---------------------|
| 1 | `{caminho}` | @{agente} | {nenhum, ou o que mudou e por quê} |

## Verificação

```text
{cole a saída real do typecheck. Em axion-hub: npx tsc -p tsconfig.app.json --noEmit}
```

| Check | Resultado |
|-------|-----------|
| Typecheck | ✅ / ❌ |
| Lint | ✅ / ❌ / não aplicável |
| Testes | ✅ {x}/{y} / área não coberta |
| AT-1 | ✅ / ❌ (como foi verificado) |

---

## Entrega

| Item | Estado | Nota |
|------|--------|------|
| Merge | {feito / pendente} | {branch ou PR} |
| Migration | {aplicada / só escrita / nenhuma} | {arquivo} |
| Back / Edge Function | {deployado / pendente} | {qual} |
| Front | {deployado / pendente} | {qual app} |
| Flag ou cron | {ligado / desligado / nenhum} | {qual} |

## Sobrou para depois

- {o que ficou de fora de propósito}
