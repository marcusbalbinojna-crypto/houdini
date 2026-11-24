# DEFINE: Tracker de uso

> O app mostra quanto cada sessão, worker e task consumiu (tokens por modelo, subagentes incluídos) e quanto resta da cota de 5 horas e semanal do Claude e do Codex, lendo só arquivos locais e a statusline das sessões que ele mesmo abre. Frente 6 da [etapa 2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md), partindo de como o Orca faz ([mapa](../../orq/tasks/proxima-etapa-do-app-seis-frentes/mapa-uso-orca.md)).

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | TRACKER_DE_USO |
| **Data** | 24/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **Origem** | Brainstorm da etapa 2, seção 3.6 ("os dois": consumo e cota), memória `plano-tracker-de-uso`, mapa de como o Orca mede uso (Orca 1.4.271), documentação oficial conferida pelo Context7 em 24/11/2026 (ver "O que as fontes permitem") |
| **Vem de** | [MODELO_POR_WORKER](./DEFINE_MODELO_POR_WORKER.md) (o `modelo` e o `effort` gravados no `worker-iniciado` e no catálogo). Conversa com [SUBAGENTES_NO_FLUXO](./DEFINE_SUBAGENTES_NO_FLUXO.md) (mesmo `--settings`, mesma pasta `subagents/`) |
| **Prepara** | Frente 7, contas de provedor: toda leitura de cota já sai ligada a uma conta |
| **Status** | Precisa de esclarecimento: três perguntas ao Marcus (Q1 a Q3, em "Perguntas abertas"), cada uma com recomendação |
| **Clarity Score** | 13/15 |

---

## Problema

1. **O Marcus não vê para onde vai o consumo.** Com vários workers em paralelo e, desde a frente 3, modelos diferentes por worker (Fable 5.2 incluso), não há como saber quanto uma task custou, qual worker pesou mais ou se a troca de modelo economizou. O app não lê `usage` de lugar nenhum: `transcricao.ts` só procura texto de mensagem (`app/src/main/orca/transcricao.ts:29-48`).
2. **O Orca não responde a pergunta certa.** Ele soma tokens por sessão, worktree, modelo e dia, nunca por task ou worker (mapa, 2.2), e nesta máquina a varredura do Claude nunca foi ligada (não existe `orca-claude-usage.json`). A cota aparece nos chips do Orca; ao sair do Orca (frente 2), o Marcus perde isso.
3. **Cota sem fonte segura.** O Orca lê a cota do Claude por um endpoint OAuth interno com o token do Marcus e a do Codex por um endpoint web interno (mapa, 1.1 e 1.2). O app não deve guardar credencial nem fazer chamada de rede nova sem decisão do Marcus.
4. **A frente 7 depende disto.** Trocar a conta de uma sessão quando a cota acaba exige saber a cota de cada conta.

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Acompanha tasks pelo Quadro e pelo Fluxo; paga assinatura (Claude Max 5x, Codex Team) | Não sabe quanto cada task e worker consumiu nem quanto resta da semana sem abrir o Orca |
| Frente 7 (contas de provedor) | Escolhe a conta de cada sessão | Precisa da cota por conta, num formato estável |

---

## Como o Orca faz e o que o app reaproveita

| Parte | Orca 1.4.271 (mapa) | App (esta frente) |
|---|---|---|
| Tokens do Claude | Varre `~/.claude/projects/**/*.jsonl` (subagentes inclusos), linha `type: "assistant"`, `message.usage`, descarta repetidas por `message.id:requestId` ficando com o maior valor de cada campo, leitura incremental por arquivo | **Mesma regra de linha e de duplicata**, mesma leitura incremental. Diferença: lê só as transcrições ligadas a sessões que o app conhece, e soma por sessão → worker → task |
| Tokens do Codex | `~/.codex/sessions/**`, eventos `token_count`, diferença entre totais | **Mesma fonte e mesma regra de diferença**, ligada ao worker Codex pela pasta, pelo horário e pelo pedido inicial |
| Cota do Claude | Endpoint OAuth interno a cada 15 min **e** `rate_limits` da statusline nos terminais do Orca | **Só a statusline**, nas sessões do app, por um `--settings` próprio de cada sessão. Sem endpoint, sem token |
| Cota do Codex | `codex app-server` (`account/rateLimits/read`) e `chatgpt.com/backend-api/wham/usage` | **`rate_limits` que o próprio Codex grava em cada `token_count` do arquivo de sessão** (achado deste define: o Orca não usa). Sem processo, sem rede |
| Custo | Tabela de preços no código, calculado na hora, rotulado como estimativa | Igual, se o Marcus quiser (Q1) |
| Por conta | Cota por conta (ativa e inativas); tokens nunca por conta | Cota ligada à conta da sessão que a leu; tokens sem conta (as transcrições não dizem a conta) |

---

## O que as fontes permitem

Detalhe e citações no [DESIGN, Passo 0](./DESIGN_TRACKER_DE_USO.md#passo-0-as-provas).

| Dado | Fonte | Documentado? |
|---|---|---|
| Cota do Claude (5 h e 7 dias) | Campo `rate_limits` do JSON da statusline, Claude Code ≥ 2.1.80: `five_hour` e `seven_day`, cada um com `used_percentage` (0 a 100) e `resets_at` (epoch em segundos). Só para assinantes Pro, Max e Ultra, só depois da primeira resposta da sessão, cada janela pode faltar, e a janela some quando passa do `resets_at` | **Sim** (code.claude.com/docs/en/statusline; changelog 2.1.80) |
| Statusline só nas sessões do app | `--settings <arquivo>` vale só para aquela sessão e vence o `~/.claude/settings.json` | **Sim** (code.claude.com/docs/en/settings, "Settings precedence") |
| Tokens por resposta do Claude | `message.usage` nas linhas `assistant` da transcrição `.jsonl`; respostas com várias ferramentas repetem o mesmo `message.id` | Parcial: a documentação descreve o `usage` e o descarte por id no Agent SDK; **o formato do `.jsonl` não é contrato público** |
| Cota do Codex | `rate_limits` dentro do evento `token_count` do arquivo de sessão (`primary`/`secondary` com `used_percent`, `window_minutes`, `resets_at`), mais `plan_type` | Sim no protocolo do Codex (`TokenCountEvent { info, rate_limits }`, código-fonte público em `codex-rs/protocol`); o arquivo de sessão em si é formato interno. Conferido num arquivo real (16 de 16 eventos com `rate_limits`, Codex 0.147.0) |
| Tokens do Codex | `info.total_token_usage` e `last_token_usage` do mesmo evento | Mesma situação |
| Endpoint `api.anthropic.com/api/oauth/usage` e `chatgpt.com/backend-api/wham/usage` | Só o mapa (código do Orca) | **Não documentados.** Exigem o token do Marcus. Fora, salvo decisão (Q3) |

---

## Objetivos

### MUST

| ID | Objetivo |
|---|---|
| M1 | **Consumo por sessão do Claude.** Para cada sessão do Claude Code ligada a uma task (do app ou do Orca), o app soma, das linhas `type: "assistant"` da transcrição: tokens de entrada, de saída, lidos do cache e gravados no cache (5 min e 1 h separados, como o `cache_creation` traz). Cada resposta conta uma vez só (M3) |
| M2 | **Subagentes inclusos.** A soma da sessão inclui as transcrições dos subagentes dela (`<sessão>/subagents/agent-*.jsonl` e `subagents/workflows/*/agent-*.jsonl`), e o app mostra a parte dos subagentes separada ("dos quais subagentes: …") |
| M3 | **Linha repetida não soma duas vezes.** Linhas com a mesma chave (`message.id` + `requestId`; sem `requestId`, `message.id`; sem os dois, `uuid`) contam uma vez, com o maior valor de cada campo, mesmo quando aparecem em arquivos diferentes (sessão retomada, bifurcada ou copiada) |
| M4 | **Por worker.** O consumo do worker é a soma de todas as sessões do Claude Code que ele teve (a atual e as de antes de um `/clear`, `sessoesAnteriores` do catálogo), ou, para worker Codex, o do arquivo de sessão do Codex ligado a ele (M9) |
| M5 | **Por task.** O total da task é a soma do orquestrador, dos workers e dos subagentes de cada um, com a quebra por papel. Quando a conversa do orquestrador cuida de mais de uma task, cada resposta do orquestrador vai para a task em que ele estava trabalhando naquele momento (a do último evento que ele gravou antes da resposta); respostas antes de qualquer evento ficam na conversa, sem task. Nenhuma resposta entra em duas tasks |
| M6 | **Por modelo.** Toda soma (sessão, worker, task) tem a quebra pelo `message.model` de cada resposta (o modelo de fato usado). Resposta `<synthetic>` (sem chamada à API) não conta |
| M7 | **Sessões do Orca também.** Orquestrador e workers que rodaram no Orca entram na task quando o app consegue ligá-los: pelo id gravado na conversa, quando existe um arquivo de transcrição com esse id; ou pelo pedido inicial da transcrição, que cita a pasta da task (`orq/tasks/<task>/`) ou a etiqueta `[orq:<task>]`. Aparecem marcados "Orca" |
| M8 | **Cota do Claude.** O app mostra, para a janela de 5 h e a semanal: porcentagem usada, quando zera e há quanto tempo foi lida. A fonte é o `rate_limits` da statusline das sessões que o app abre (Claude Code ≥ 2.1.80). A última leitura fica gravada e vale para todo o app |
| M9 | **Cota e consumo do Codex.** A cota (5 h e semanal, mais o plano) vem do `rate_limits` do evento `token_count` mais recente dos arquivos de sessão do Codex; o consumo de um worker Codex vem do arquivo de sessão cujo `cwd` é a pasta do worker, aberto até 2 minutos depois do worker e cujo primeiro pedido é o pedido inicial que o app mandou |
| M10 | **"Sem dado", nunca zero.** Sem leitura, a cota mostra "sem dado" com o motivo: nenhuma sessão do app respondeu ainda; a janela não veio (plano sem cota, conta de API); a janela já zerou e não houve leitura depois ("zerou às 14:00, sem leitura nova"). Sessão sem transcrição encontrada mostra "sem transcrição", não 0 tokens. Zero só aparece quando a fonte disse zero |
| M11 | **Por conta.** Toda leitura de cota guarda a conta que a produziu: para o Claude, a pasta de configuração da sessão (`CLAUDE_CONFIG_DIR`, ou `~/.claude` quando não há); para o Codex, a pasta `CODEX_HOME` do arquivo lido (ou `~/.codex`). Hoje há uma conta de cada; a estrutura aceita várias, para a frente 7. Leitura de uma conta nunca sobrescreve a de outra |
| M12 | **A statusline global continua do Orca.** O app não grava em `~/.claude/settings.json` nem em nenhum arquivo do Orca. A statusline do app só existe nas sessões que ele abre, pelo `--settings` que já usa para os ganchos |
| M13 | **A tela do terminal não muda.** A statusline do app não imprime nada: os terminais do app continuam com a mesma tela de hoje (onde a statusline do Orca já sai sem imprimir, porque o app tira as variáveis `ORCA_*`), e a leitura do estado pela tela continua valendo |
| M14 | **Sem credencial e sem rede nova.** O app não lê `.credentials.json`, `auth.json` nem o Keychain, não chama endpoint e não roda `orca account list`. Toda fonte é arquivo local ou o canal local que já existe (salvo a resposta de Q3) |
| M15 | **Funciona com o Orca fechado** e depois de reabrir o app: os números voltam do que ficou gravado, sem reler as transcrições inteiras, e continuam de onde pararam |
| M16 | **Não trava o app.** A leitura das transcrições roda fora da linha principal do processo de fundo; a primeira leitura de uma transcrição grande não atrasa a tela nem os ganchos |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | **Custo estimado em US$**, rotulado como equivalente a preço de API (Q1) |
| S2 | O worker mostra o modelo pedido (frente 3) ao lado dos modelos usados, e marca quando diferem (ex.: subagente com modelo fixo, `/workflow:build`) |
| S3 | O consumo do worker aparece enquanto ele trabalha, atualizado em até 5 s com a janela visível |

### COULD

| ID | Objetivo |
|---|---|
| C1 | `orq.mjs uso --task <t>` devolve o consumo e a cota ao orquestrador, para ele pesar a escolha de modelo |
| C2 | Aviso quando a cota semanal passar de 80% e de 95% |
| C3 | Quebra por dia |

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | Soma de tokens de uma sessão, conferida contra uma contagem independente (script de aceite que lê o mesmo `.jsonl` com a regra de M3) | 100% igual, em 5 transcrições reais do Marcus, inclusive uma com subagentes |
| SC2 | Cota do Claude no app contra o `/usage` da mesma sessão, logo depois de uma resposta | diferença ≤ 1 ponto percentual em cada janela |
| SC3 | Cota do Codex no app contra o último `token_count` do arquivo mais recente | igual |
| SC4 | Atualização do consumo depois de uma resposta nova numa sessão ligada, com a janela visível | ≤ 5 s |
| SC5 | Atualização da cota do Claude depois de uma resposta numa sessão do app | ≤ 3 s |
| SC6 | Reabrir o app | números na tela em ≤ 2 s; nenhum arquivo relido do começo |
| SC7 | Primeira leitura (todas as transcrições ligadas a tasks dos projetos cadastrados) | em segundo plano; nenhum tick do motor (250 ms) atrasado mais que 100 ms por causa dela |
| SC8 | Regressão | `npm run check` e `npm run aceite:terminal` em `app/` continuam passando; `~/.claude/settings.json` igual byte a byte antes e depois |

---

## Testes de aceite

Todos podem falhar hoje: o app não lê `usage`, não tem statusline e não mostra cota.

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-U01 | Transcrição de teste com uma resposta gravada em 3 linhas (mesmo `message.id` e `requestId`; `output_tokens` 10, 10 e 412) e outra resposta normal | O app soma a sessão | A primeira resposta conta uma vez, com 412 de saída; o total bate com a soma das duas respostas, não das quatro linhas (M3) |
| AT-U02 | A mesma resposta (mesmo `message.id` e `requestId`) aparece em duas transcrições da mesma task (sessão bifurcada ou retomada em arquivo novo) | O app soma a task | Conta uma vez (M3) |
| AT-U03 | Linha sem `requestId` e linha sem `message.id`; linha com JSON quebrado; última linha do arquivo pela metade (sendo gravada) | O app lê; depois o Claude Code termina a linha | As duas primeiras contam pela chave reserva; a quebrada é ignorada; a incompleta não conta na primeira leitura e conta uma vez na seguinte (M3) |
| AT-U04 | Sessão do app com 2 subagentes (um em `subagents/`, um em `subagents/workflows/wf_x/`) | O app soma a sessão | O total inclui os dois; "dos quais subagentes" mostra a soma deles; bate com o SC1 (M2) |
| AT-U05 | Task com orquestrador no app e dois workers do app (um Haiku, um Opus), já parados | Abrir o painel da task | Cada worker mostra seus tokens e o modelo usado; o total da task é orquestrador + workers + subagentes, e a soma das partes mostradas bate com o total; quebra por modelo com Haiku e Opus (M4, M5, M6) |
| AT-U06 | Worker que deu `/clear` no meio (duas sessões do Claude Code no mesmo terminal) | Painel da task | O worker soma as duas sessões (M4) |
| AT-U07 | Conversa do app que cuida de duas tasks (A e B); o orquestrador gravou um evento em A, respondeu, gravou em B, respondeu | Painel de A e de B | Cada resposta está em uma task só, pela regra do último evento; a soma de A + B + "conversa sem task" é igual ao total da sessão do orquestrador (M5) |
| AT-U08 | Task conduzida no Orca: conversa com `sessionId` que tem transcrição com esse nome, e um worker do Orca cujo primeiro pedido cita `.claude/orq/tasks/<task>/brief-x.md` | Painel da task, com o Orca aberto e depois fechado | O orquestrador e o worker do Orca aparecem com consumo e a marca "Orca", nas duas situações (M7, M15) |
| AT-U09 | Sessão do app aberta, Claude Code ≥ 2.1.80, conta Max | O agente responde uma vez | Em ≤ 3 s a faixa mostra Claude 5 h e semana com porcentagem e horário de reset; diferença ≤ 1 ponto contra o `/usage` da mesma sessão (M8, SC2) |
| AT-U10 | App instalado; Orca aberto com um terminal do Claude | O app abre e fecha várias sessões | `~/.claude/settings.json` igual byte a byte; a linha de comando das sessões do app tem `--settings` com `statusLine`; o chip de cota do Orca continua atualizando pelo terminal do Orca (M12) |
| AT-U11 | Sessão do app com a statusline nova | O agente trabalha, para, abre pedido de permissão | A tela do terminal não ganha linha de statusline; trabalhando, parado e pedido aberto continuam detectados; `npm run aceite:terminal` passa (M13) |
| AT-U12 | App novo, `uso.json` apagado, nenhuma sessão do app aberta | Abrir o app | Faixa: "Claude: sem dado (nenhuma sessão do app respondeu ainda)", nunca "0%" (M10) |
| AT-U13 | Leitura gravada com a janela de 5 h zerando às 14:00 | Passa das 14:00 sem resposta nova | A janela de 5 h mostra "zerou às 14:00, sem leitura nova", não a porcentagem velha nem 0%; a semanal continua com a leitura e a idade dela (M10) |
| AT-U14 | Leitura válida gravada nas duas janelas; depois, (1) statusline sem o objeto `rate_limits` (início de sessão, antes da primeira resposta, ou conta de API) e (2) statusline com `rate_limits` só com `seven_day` | O script manda as duas | (1) não muda nada: as duas janelas continuam com a leitura anterior e a idade dela; (2) a semanal mostra o número novo e a de 5 h mostra "sem dado (a sessão não informou)", nunca 0% (M10) |
| AT-U15 | Arquivo de sessão do Codex com `token_count` e `rate_limits` (`primary` 3%, 300 min; `secondary` 44%, 10080 min; `plan_type` team) | Abrir o app | Faixa: Codex 5 h 3%, semana 44%, com os resets; sem nenhum arquivo do Codex, "Codex: sem dado" (M9, M10) |
| AT-U16 | Worker Codex aberto pelo app numa worktree; o arquivo de sessão dele tem uma compactação (o total acumulado cai no meio) | Painel da task | O worker Codex mostra tokens iguais à soma das diferenças positivas, sem contar negativo nem dobrar depois da compactação; com outro arquivo Codex na mesma pasta aberto 10 minutos antes, este não é ligado ao worker (M9) |
| AT-U17 | Leitura de cota de uma sessão com `CLAUDE_CONFIG_DIR=X` (teste de unidade) e outra sem | O serviço guarda as duas | Duas contas, `X` e `~/.claude`, cada uma com a sua leitura; a de `X` não troca a de `~/.claude` (M11) |
| AT-U18 | App aberto com consumo e cota mostrados | Sair pelo ícone, abrir de novo | Os mesmos números em ≤ 2 s; o registro de leitura mostra só o trecho novo de cada arquivo, nenhum lido do começo (M15, SC6) |
| AT-U19 | Orca fechado | Abrir o app e trabalhar numa sessão do app | Consumo e cota funcionam; nenhum aviso de erro de uso por causa do Orca (M15) |
| AT-U20 | Código do build | Procurar nos módulos novos | Nenhuma leitura de `.credentials.json`, `auth.json`, nenhum `fetch`, `http`, `https` ou `net.connect` para fora do canal local, nenhuma chamada a `orca account` (M14) |
| AT-U21 | Worker do catálogo sem `transcricao` e cujo arquivo não existe mais | Painel da task | O worker mostra "sem transcrição", e o total da task diz "parcial" (M10) |
| AT-U22 | Transcrição de 50 MB ligada a uma task, lida pela primeira vez | Abrir o app | A tela continua respondendo; nenhum tick do motor atrasa mais que 100 ms (M16, SC7) |
| AT-U23 | (Se Q1 = custo) Transcrição de teste com tokens conhecidos de Opus 5.5, Fable 5.2 e um modelo fora da tabela | Painel da task | O custo é o da fórmula da tabela; o modelo fora da tabela mostra "sem preço" e o total diz "parcial", não soma 0 (S1) |

---

## Fora do escopo

- **Endpoints internos** (`api.anthropic.com/api/oauth/usage`, `chatgpt.com/backend-api/wham/usage`) e o `codex app-server`: precisam de credencial ou chamam a rede. Só entram se o Marcus decidir em Q3.
- **Cota de contas inativas** (que não rodaram nenhuma sessão): entra na frente 7, com a fonte que ela escolher.
- **Tokens por conta:** as transcrições não dizem qual conta respondeu e os perfis do Orca apontam para a mesma pasta (mapa, 3).
- **Sessões que não são de task** (todas as de `~/.claude/projects`), totais do projeto e do dia: o app lê só o que liga a uma task.
- **O Haiku dos títulos curtos** (`titulos.ts`): roda com `--no-session-persistence`, sem transcrição; o consumo é pequeno e fica de fora.
- **OpenCode, Gemini, Cursor** e outros provedores.
- **Ler os caches do Orca** (`orca-*-usage.json`): formato interno, e o do Claude nem existe aqui.
- **Mudar a statusline global**, encadear a do Orca ou mostrar texto na statusline dos terminais do app.
- **Contexto da sessão** (quanto da janela de contexto está ocupado): a statusline traz, mas não foi pedido.
- **Cobrança real da assinatura:** o app não sabe o que o Marcus paga; o custo, se houver, é a preço de API.
- C1, C2 e C3 ficam para depois, salvo pedido.

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | A statusline global pertence ao Orca (`~/.claude/settings.json` → `claude-statusline.cmd`) | Statusline só por `--settings` de cada sessão do app (M12) |
| Técnica | Sem credencial e sem rede nova sem decisão do Marcus (brief) | Cota do Claude só onde a statusline do app roda; sem leitura de contas inativas |
| Técnica | O `rate_limits` só chega depois da primeira resposta e só nas sessões do app | Sem sessão do app respondendo, a cota do Claude envelhece e mostra a idade; depois do reset, "sem dado" (M10) |
| Técnica | Formato do `.jsonl` do Claude Code e do arquivo de sessão do Codex não é contrato público | Parser tolerante (linha ruim é ignorada), testes com amostras reais, versão do Claude Code e do Codex anotada nas premissas |
| Técnica | `~/.claude/projects` tem 870 transcrições, 5,7 GB (3,5 GB dos últimos 30 dias) | Ler só o que liga a uma task; leitura incremental; fora da linha principal (M16) |
| Técnica | O catálogo do app guarda até 200 sessões (`LIMITE_DO_CATALOGO`, `catalogo.ts:47`) e o motor lê até 200 eventos por task (`LIMITE_DE_EVENTOS`, `projetos.ts:28`) | O tracker grava a própria ligação sessão → worker → task, e lê os eventos da task sem esse limite |
| Técnica | O app tira `ORCA_*` do ambiente dos terminais (`gerente.ts:42`) | A statusline do Orca já sai sem imprimir nos terminais do app; trocar pela do app não muda a tela (M13) |
| Técnica | Frente 4 (subagentes) mexe no mesmo `ganchos.json` e na mesma pasta `subagents/` | O `--settings` ganha a chave `statusLine` ao lado de `hooks`; a leitura de tokens dos subagentes não depende do build da frente 4 |
| Processo | Build no `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e passo a passo de como conferir no app | - |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | App Electron com React em `app/` |
| **Camadas** | Script de statusline (`app/scripts/`) → canal local (`canal/servidor.ts`) → serviço de uso no processo de fundo (`app/src/main/uso/`, novo, com uma thread de leitura) → retrato do motor (`estado.ts`, `protocolo.ts`) → faixa do topo (`App.tsx`), painel da task (`PainelDaTask.tsx`), dica do Fluxo (`fluxo.ts`) | O canal hoje recusa tipos desconhecidos (`servidor.ts:58`): ganha o tipo `statusline` |
| **KB** | Nenhum domínio do projeto. Documentação: Context7 `/websites/code_claude` (statusline, settings, changelog, costs, agent-sdk/cost-tracking), `/openai/codex` (protocolo `TokenCountEvent`, `account/rateLimits/read`), `/websites/electron-vite_guide` (worker threads) | - |
| **Banco** | Nenhum | Arquivo novo `uso.json` na pasta de dados do app |
| **Ordem de entrega** | Uma entrega (app local) | - |
| **Dependências novas** | Nenhuma | `worker_threads` do Node, já disponível |

---

## Contrato de dados

### Inventário de origem

| Origem | Onde | Situação hoje |
|---|---|---|
| Transcrição do Claude Code | `~/.claude/projects/<pasta>/<sessão>.jsonl` e `<sessão>/subagents/**/agent-*.jsonl` | Lida só para texto (`transcricao.ts`); `usage` ignorado |
| JSON da statusline | Entrada padrão do comando `statusLine` | Vai para o script do Orca, que sai sem fazer nada nos terminais do app |
| Arquivo de sessão do Codex | `~/.codex/sessions/AAAA/MM/DD/rollout-*.jsonl` (460 arquivos, 154 MB) | Não lido |
| Catálogo do app | `%APPDATA%\orquestrador-app\sessoes.json` | `claudeSessionId`, `sessoesAnteriores`, `transcricao`, `task`, `papel`, `modelo`, `pasta`, `criadaEm` |
| Eventos da task | `.claude/orq/tasks/<task>/eventos.jsonl` | `worker-iniciado` com `workerApp`, `modelo`, `effort`; `worker-movido` |
| Conversas | `.claude/orq/conversas/<C-id>.json` | `claudeSessionId` (app) ou `sessionId` (Orca) |

### Contrato entregue (à tela e à frente 7)

| Campo | Tipo | Significado |
|---|---|---|
| `Tokens` | `{ entrada, saida, cacheLido, cacheGravado5m, cacheGravado1h }` (Claude) ou `{ entrada, entradaEmCache, saida, saidaDeRaciocinio }` (Codex) | Somas; números inteiros ≥ 0 |
| `ConsumoDe<sessão\|worker\|task>` | `{ total: Tokens, porModelo: Record<modelo, Tokens>, subagentes: Tokens, parcial: boolean, origem: 'app' \| 'orca' }` | `parcial` = alguma parte sem transcrição ou sem preço |
| `JanelaDeCota` | `{ usadoPct, zeraEm, lidaEm, fonte }` ou `{ semDado: motivo }` | `usadoPct` de 0 a 100; datas em ms |
| `CotaDaConta` | `{ provedor: 'claude' \| 'codex', conta, plano?, cincoHoras: JanelaDeCota, semana: JanelaDeCota }` | `conta` = pasta de configuração normalizada (M11) |

### Atualidade, completude e linhagem

- Consumo: cada número sai de linhas de transcrição; o app guarda, por arquivo, até onde leu. Nada é preenchido por estimativa: transcrição ausente vira "parcial".
- Cota: cada leitura guarda de onde veio (`statusline` + terminal, ou arquivo do Codex) e quando.

---

## Premissas

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-U1 | O `rate_limits` vem na statusline para o plano do Marcus (Max) | Sem cota do Claude | [x] Documentação: "only for claude.ai Pro, Max, and Ultra subscribers … after the first API response"; mapa: plano `max_5x` |
| A-U2 | `statusLine` dentro do `--settings` vence o `~/.claude/settings.json` só naquela sessão | Sobrescrever a global seria o único caminho | [x] Documentação (settings precedence: command line acima de user settings, "for that session only"). [ ] Sem prova prática: AT-U10 prova |
| A-U3 | Uma statusline que não imprime nada não muda a tela | Linha nova quebraria a leitura de estado pela tela | [x] É o que acontece hoje nos terminais do app (a do Orca sai sem imprimir sem `ORCA_PANE_KEY`, que o app tira). AT-U11 prova com a do app |
| A-U4 | O comando da statusline herda o ambiente da sessão (`ORQ_APP_*`, `CLAUDE_CONFIG_DIR`) | O script não saberia o terminal nem a conta | [ ] Não documentado; os ganchos herdam (`gancho.cjs`) e o script do Orca lê `ORCA_PANE_KEY` e `CLAUDE_CONFIG_DIR` da mesma forma. Primeiro passo do build |
| A-U5 | `output_tokens` da transcrição é o final, não o provisório do início da resposta | A saída ficaria subestimada | [~] A documentação avisa que no Agent SDK o `output_tokens` de cada mensagem é provisório. Em 2 transcrições reais (230 respostas, 404 linhas) os valores repetidos são iguais entre si e plausíveis (ex.: 3.267 e 5.286 com `stop_reason: tool_use`). A regra "maior valor" de M3 protege nos dois casos; SC1 confere contra `/usage` |
| A-U6 | As linhas dos subagentes trazem o `sessionId` da sessão-mãe e ficam em `<sessão>/subagents/` | Subagentes não seriam achados | [x] Mapa 2.1 e DESIGN da frente 4 (F7, F8) |
| A-U7 | O `token_count` do Codex traz `rate_limits` | Sem cota do Codex sem rede | [x] Protocolo (`TokenCountEvent { info, rate_limits }`) e arquivo real de 19/11/2026 (Codex 0.147.0, 16 de 16 eventos) |
| A-U8 | O arquivo de sessão do Codex começa com `session_meta` (`id`, `timestamp`, `cwd`) e o primeiro `user_message` é o pedido inicial | O worker Codex não seria ligado | [~] `session_meta` com `cwd` e `timestamp` conferido num arquivo de `codex exec`; o worker do app roda o Codex interativo, não conferido. Primeiro passo do build |
| A-U9 | O total acumulado do Codex pode cair (compactação) | Soma por diferença erraria | [x] Protocolo: `fill_to_context_window` refaz o total depois da compactação; por isso só diferenças positivas contam (AT-U16) |
| A-U10 | O `.jsonl` do Claude tem `requestId` em quase toda linha `assistant` | A chave reserva seria a regra | [x] 2 linhas sem `requestId` em 347 de uma transcrição real |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Quatro lacunas, com arquivo e o que o Orca faz |
| Usuários | 3 | Marcus e a frente 7 |
| Objetivos | 2 | Fontes e regras fechadas; custo (Q1) e lugar na tela (Q2) dependem do Marcus |
| Sucesso | 3 | Conferível contra contagem independente e contra `/usage` |
| Escopo | 2 | Fronteira de rede e credencial depende de Q3 |
| **Total** | **13/15** | |

---

## Perguntas abertas

Três perguntas que só o Marcus responde. Cada uma está no ponto do DESIGN onde a resposta muda o desenho, com a recomendação já desenhada; responder outra coisa muda só constantes e um componente da tela.

**Q1. Custo em US$.**
[NEEDS CLARIFICATION: Q1 — mostrar custo estimado em US$ além dos tokens? (a) só tokens; (b) tokens e custo estimado "equivalente a preço de API", com a tabela de preços no código conferida na página de preços no build (recomendado: com assinatura o custo não é cobrado, mas é a melhor medida para comparar modelos, já que o Fable custa o dobro do Opus por token e a cota anda com isso); (c) custo só na dica, ao passar o mouse]

**Q2. Onde fica na tela.**
[NEEDS CLARIFICATION: Q2 — onde mostrar? (a) cota em dois chips na faixa de status do topo (Claude e Codex, com 5 h e semana; detalhes ao passar o mouse) e consumo num bloco "Consumo" no painel da task (total, por papel, por worker, por modelo) e na dica do node do worker no Fluxo (recomendado: usa lugares que já existem e não cria tela nova); (b) uma aba nova "Uso" com tabela por task, worker e modelo; (c) as duas]

**Q3. Fonte extra para a cota, com rede.**
[NEEDS CLARIFICATION: Q3 — quando não houver leitura recente das sessões do app (ex.: o Marcus só usou o Orca), completar a cota por outra fonte? (a) não: só fontes locais, e a faixa mostra a idade da leitura (recomendado: sem rede e sem credencial; a semanal muda devagar e qualquer sessão do app a atualiza); (b) com o Orca aberto, `orca account list --json` no máximo uma vez a cada 15 min e só se a leitura local tiver mais de 15 min (o Orca pode chamar a rede por conta dele, mas o app não toca em credencial; traz também as contas inativas); (c) chamar o endpoint OAuth interno do Claude e o `wham/usage` do Codex com o token do Marcus (não recomendado: não documentados, exigem ler a credencial, podem quebrar a qualquer versão e o Orca já sofre 429 neles)]

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial, a partir do brainstorm 3.6, do mapa do Orca e da documentação conferida no Context7 |

## Próximo passo

Respostas de Q1 a Q3 pelo Marcus (`/workflow:iterate`); o DESIGN já foi escrito junto: [DESIGN_TRACKER_DE_USO](./DESIGN_TRACKER_DE_USO.md).
