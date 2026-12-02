<p align="center"><img src="app/resources/logo/houdini.png" alt="Houdini" width="160"></p>

# Houdini

O Houdini é um app de Windows que reúne numa janela só as sessões de agentes de IA de todos os seus projetos: Claude
Code, e também Codex, Antigravity (`agy`) e OpenCode. Cada conversa abre um **orquestrador** (uma sessão do Claude Code
com a skill `orq`) que transforma o seu pedido em tasks, abre **workers** em terminais próprios, junta o resultado e
sobe para você só o que é decisão sua.

> **Só para Windows** (10 ou 11, x64). O código usa `where`, `cmd.exe`, PowerShell, ConPTY e `%LOCALAPPDATA%`; não há
> build para macOS nem Linux.

O que o app faz:

- **Conversas** (Ctrl+1): a lista de sessões de todos os projetos, com o que espera você no topo; o terminal de verdade
  de cada sessão (cores, menus, digitação direta); e, ao lado, a task da conversa: pedido, critérios, workers,
  decisões e eventos.
- **Quadro** (Ctrl+2): as tasks de todos os projetos em colunas (A confirmar, Esperando você, Em andamento, Na fila,
  Parada, Concluída).
- **Fluxo** (Ctrl+3): o mapa ao vivo dos agentes de uma task, com os subagentes que cada sessão dispara e o contexto
  usado.
- **Modos de gasto**: cinco perfis, do Ultra Econômico ao All In, que escolhem modelo e effort do orquestrador e dos
  workers.
- **Serviço de terminais**: os agentes rodam num processo separado, então reiniciar ou atualizar o app não interrompe
  ninguém.
- **Consumo e cota**: tokens e custo estimado por task, a cota de 5 h e da semana do Claude e a do Codex.
- **Atualização**: o app consulta as releases deste repositório e instala a versão nova no seu clique.

## Instalar com o Claude Code

Esta seção é escrita para um agente. Abra o Claude Code no PC novo e peça: *"Siga a seção 'Instalar com o Claude
Code' do README de https://github.com/marcusbalbinojna-crypto/houdini"*.

**Agente, siga os passos em ordem, no PowerShell.** Não pule a conferência de cada passo. Quando o passo for manual,
pare, explique à pessoa o que ela precisa fazer e espere a resposta dela.

### 1. Conferir o sistema

```powershell
(Get-CimInstance Win32_OperatingSystem).Caption
[Environment]::Is64BitOperatingSystem
```

Precisa ser Windows 10 ou 11 e `True`. Se não for, pare e diga à pessoa que o Houdini não roda nesta máquina.

### 2. Conferir e instalar os pré-requisitos

| Programa | Para quê | Obrigatório |
|---|---|---|
| Claude Code | O orquestrador e os workers do Claude | Sim |
| Node.js LTS | Roda os ganchos e a statusline das sessões; sem ele o app abre, mas sem estado das sessões nem cota | Sim |
| Git | Cada conversa e cada worker trabalham numa branch e numa worktree próprias | Sim |

Veja o que já existe:

```powershell
where.exe claude; where.exe node; where.exe git
Test-Path "$env:USERPROFILE\.local\bin\claude.exe"
node --version; git --version; claude --version
```

Instale só o que faltar:

```powershell
winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements
irm https://claude.ai/install.ps1 | iex   # instalador nativo do Claude Code: cria ~/.local/bin/claude.exe
```

O `winget` não atualiza o PATH do terminal que já está aberto. Recarregue antes de conferir de novo:

```powershell
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
node --version; git --version; claude --version
```

Os três precisam responder com uma versão. Se o `winget` não existir, peça à pessoa para instalar o "Instalador de
Aplicativo" pela Microsoft Store, ou baixar o Node em <https://nodejs.org> e o Git em <https://git-scm.com>.

Ou use o painel **Ferramentas** do app (botão no topo, ao lado de "Nova conversa"), se o Houdini já estiver instalado:
ele mostra Claude Code, Codex, Node e Git como instalado (com a versão) ou ausente, e o botão "Instalar" roda o
instalador oficial num terminal do próprio app. Ao terminar, o painel relê o PATH e confere de novo sozinho.

### 3. Baixar o instalador da última release

Com o GitHub CLI (`gh`), se ele estiver instalado:

```powershell
$pasta = Join-Path $env:TEMP 'houdini-instalador'
New-Item -ItemType Directory -Force $pasta | Out-Null
gh release download --repo marcusbalbinojna-crypto/houdini --pattern 'Houdini-Setup-*.exe' --pattern 'latest.yml' --dir $pasta --clobber
$exe = Get-ChildItem $pasta -Filter 'Houdini-Setup-*.exe' | Sort-Object LastWriteTime | Select-Object -Last 1
```

Sem o `gh`, pela API pública do GitHub (não precisa de login):

```powershell
$pasta = Join-Path $env:TEMP 'houdini-instalador'
New-Item -ItemType Directory -Force $pasta | Out-Null
$release = Invoke-RestMethod 'https://api.github.com/repos/marcusbalbinojna-crypto/houdini/releases/latest'
$anexo = $release.assets | Where-Object { $_.name -like 'Houdini-Setup-*.exe' }
Invoke-WebRequest $anexo.browser_download_url -OutFile (Join-Path $pasta $anexo.name)
Invoke-WebRequest 'https://github.com/marcusbalbinojna-crypto/houdini/releases/latest/download/latest.yml' -OutFile (Join-Path $pasta 'latest.yml')
$exe = Get-Item (Join-Path $pasta $anexo.name)
```

Confira a integridade antes de rodar. O instalador não é assinado; o que garante que ele é o publicado é o `sha512` do
`latest.yml` da release:

```powershell
$esperado = [regex]::Match((Get-Content -Raw (Join-Path $pasta 'latest.yml')), '(?m)^sha512:\s*(\S+)').Groups[1].Value
$sha = [Security.Cryptography.SHA512]::Create()
$calculado = [Convert]::ToBase64String($sha.ComputeHash([IO.File]::ReadAllBytes($exe.FullName)))
$calculado -eq $esperado
```

Precisa dar `True`. Se der `False`, apague o arquivo, não rode e avise a pessoa.

### 4. Rodar o instalador

A instalação é por usuário (não pede administrador) e vai para `%LOCALAPPDATA%\Programs\Houdini`. Rode em silêncio:

```powershell
Start-Process -FilePath $exe.FullName -ArgumentList '/S' -Wait
Test-Path "$env:LOCALAPPDATA\Programs\Houdini\Houdini.exe"
```

**Manual (peça à pessoa):** o instalador não tem assinatura de código. Se aparecer a tela azul "O Windows protegeu o
computador" (SmartScreen), a pessoa clica em **Mais informações** e depois em **Executar assim mesmo**. Se ela preferir
o assistente com a escolha de pasta, rode o mesmo comando sem `/S`.

### 5. Login no Claude Code

**Manual (peça à pessoa):** o Houdini usa o login do Claude Code de quem está no PC; cada pessoa usa a própria conta.
Se você, agente, está rodando no Claude Code desta máquina com uma conta do Claude, o login já existe. Senão, peça à
pessoa para abrir um PowerShell, rodar `claude` e seguir o login no navegador, ou usar o painel **Ferramentas** do
app: o botão "Fazer login" abre o `claude` (ou o `codex login`) num terminal do app. Você não faz esse login por ela e
não lê o arquivo de credenciais; o app também não.

Para conferir sem abrir o arquivo:

```powershell
Test-Path "$env:USERPROFILE\.claude\.credentials.json"
```

### 6. Abrir o app e instalar a skill

```powershell
Start-Process "$env:LOCALAPPDATA\Programs\Houdini\Houdini.exe"
```

No primeiro start o app cria a pasta de dados (`%APPDATA%\orquestrador-app`), procura o `claude` e o `node` e sobe o
serviço de terminais (copia cerca de 260 MB para `%LOCALAPPDATA%\Houdini\servico`).

**Manual (peça à pessoa):** no topo da janela aparece a faixa "A skill orq não está instalada". A pessoa clica em
**Instalar a skill**. Isso copia a skill do orquestrador para `~/.claude/skills/orq`. Até esse clique, o app não abre
conversa nova.

Depois, a pessoa cadastra os projetos: botão **Projetos**, **Adicionar pasta…**, e escolhe a pasta de um repositório
git.

### 7. Conferir a instalação

```powershell
Get-Process Houdini -ErrorAction SilentlyContinue | Select-Object -First 1 Id, Path
(Get-Item "$env:LOCALAPPDATA\Programs\Houdini\Houdini.exe").VersionInfo.ProductVersion
Test-Path "$env:APPDATA\orquestrador-app\ganchos.json"          # o app abriu e achou o node
Test-Path "$env:USERPROFILE\.claude\skills\orq\SKILL.md"         # a skill foi instalada
```

Tudo certo quando:

- o processo `Houdini` aparece, e a versão é a da release baixada (a mesma do nome do instalador);
- `ganchos.json` existe (sem ele, o app não achou o `node`: volte ao passo 2);
- `SKILL.md` existe e a faixa da skill sumiu do topo da janela;
- a faixa de status do topo mostra "terminais no serviço" e a versão (`v0.x.y`).

Por fim, peça à pessoa para abrir a primeira conversa (**Nova conversa**, Ctrl+N), escolher o projeto e escrever um
pedido pequeno. Se o terminal do orquestrador abrir e responder, a instalação terminou. Apague a pasta
`houdini-instalador` do `%TEMP%`.

### Opcionais

Só para quem for usar esses modos. O Houdini não lê as credenciais de nenhum deles.

| Programa | Para quê | Como instalar |
|---|---|---|
| Codex | Workers do Codex (`--agente codex`) e a cota dele no rodapé | `npm i -g @openai/codex` e depois `codex login` (manual, pela pessoa) |
| Antigravity (`agy`) | Workers do Antigravity (`--agente agy`); a cota no rodapé pede a versão 1.1.11 ou mais nova | Pelo instalador oficial do Antigravity; o login é feito pela pessoa |
| OpenCode | Workers do OpenCode (`--agente opencode`) e o Modo OpenCode da janela Nova conversa | `npm i -g @opencode/cli@2.4.3` e depois `opencode auth login opencode-go` (manual: a chave é digitada só pela pessoa, nunca pelo agente) |
| Orca | As sessões abertas no Orca aparecem também no Houdini, como chat; e o plugin do quadro (congelado) | Pelo instalador do Orca; o plugin precisa deste repositório clonado (veja "Plugin do Orca") |
| GitHub CLI (`gh`) | Só o download do passo 3 e a publicação de releases | `winget install --id GitHub.cli -e` |

Depois de instalar um opcional, reabra o Houdini para ele achar o comando no PATH.

## Usar

1. **Nova conversa** (Ctrl+N): escolha o projeto, o modo de gasto e escreva o pedido. O app abre o orquestrador num
   terminal próprio. Num projeto com git, a conversa ganha a branch `orq/conversa/<C-xxxxxx>` e uma worktree em
   `.claude/worktrees/`; o trabalho só volta para a sua branch no fim, por merge local, sem push.
2. O orquestrador transforma o pedido em task. Pedido claro vira task confirmada direto; pedido ambíguo, ou ideia dele,
   aparece como cartão **Confirmar a task**.
3. Ele abre workers (no máximo 8 por task), cada um no seu terminal e na sua worktree. Você pode digitar em qualquer
   um. Pedidos de permissão de um worker são respondidos por você, no terminal dele.
4. O que é decisão sua (mudança de escopo, ação difícil de desfazer, escolha técnica com perda) vira um cartão em
   destaque e uma notificação do Windows.
5. Fechar a janela só esconde o app; os agentes seguem trabalhando. O ícone perto do relógio tem **Reiniciar o
   Houdini** e **Sair**.

O que o app grava: `.claude/orq/` e `.claude/worktrees/` dentro de cada projeto; a pasta de dados
`%APPDATA%\orquestrador-app`; o serviço de terminais em `%LOCALAPPDATA%\Houdini\servico`; e, quando você pede,
`~/.claude/skills/orq`. Do Claude Code ele só lê as transcrições, `~/.claude/jobs` e o token de acesso, para a
consulta da cota.

### Rede

O app só vai à rede em dois casos:

- **Cota da semana do Claude**: a cada 15 min, `GET https://api.anthropic.com/api/oauth/usage`, com o token do login do
  Claude Code de quem está no PC. Só lê; não renova nem grava o token.
- **Atualização**: 10 s depois de abrir e a cada 6 h, consulta as releases deste repositório em `api.github.com`, sem
  token. Só baixa quando você clica em **Baixar** e só instala em **Reiniciar para atualizar**. Nunca envia conversa,
  sessão, projeto, caminho de arquivo nem uso.

## Modo escritório

Para um PC de escritório em que cada pessoa trabalha numa pasta própria de uma unidade de rede. Nada é instalado nem
configurado no servidor de arquivos: tudo acontece no PC.

**Vem desligado.** Desligado, o app funciona como descrito acima: sem pergunta, sem faixa, sem pasta criada e com a
mesma linha do `claude`. Liga e desliga no menu do ícone perto do relógio, em **Modo escritório**. A preferência fica
no `orquestrador.json` de cada usuário do Windows, então cada conta liga a sua. Desligar não desfaz nada no disco e
guarda o nome e a pasta: ligar de novo não pergunta de novo.

Com ele ligado:

1. **Quem usa este PC?** Na primeira vez, o app pergunta o nome da pessoa (sugere o usuário do Windows) e a pasta base
   na unidade de rede (uma sugestão, que ela confirma ou troca). O nome segue a regra de nome de pasta do Windows. O
   app cria `<pasta base>\<nome>` e a põe na lista de projetos; se a pasta já existe, pergunta antes se ela é da
   pessoa.
2. **Projetos.** **Adicionar pasta…** abre na pasta da pessoa, e **Novo projeto** cria `<pasta da pessoa>\<nome>`, sem
   git, e o põe na lista.
3. **Preparar este PC.** Uma faixa avisa que o PC não está preparado. O botão abre uma tela que mostra, antes de pedir
   qualquer coisa, o caminho do arquivo (`C:\Program Files\ClaudeCode\managed-settings.d\houdini.json`), o conteúdo
   exato e o limite (abaixo). Antes do administrador, ela confere, sem elevação:
   - o Claude Code na versão 2.1.314 ou mais nova (o painel Ferramentas instala ou atualiza);
   - nenhuma política do Claude Code no registro (`HKLM\SOFTWARE\Policies\ClaudeCode`), que valeria mais que o
     arquivo;
   - `additionalDirectories` no `~/.claude/settings.json` da pessoa. Este é só aviso: a trava vale fora das pastas
     listadas ali, e o botão vira **Preparar mesmo assim**.

   Depois, uma janela do Windows pede o administrador: um PowerShell elevado cria a pasta, confere que só
   Administradores e SISTEMA gravam nela e grava o arquivo. Ele não lê a unidade de rede nem o perfil da pessoa, não
   instala nada e não toca no `managed-settings.json`. Se o arquivo no disco já for igual ao modelo, essa janela não
   aparece. Por fim, o app relê o arquivo e abre o `/status` do Claude Code num terminal do painel Ferramentas, na pasta
   da pessoa, para conferir que a fonte é "Enterprise managed settings (drop-ins)"; se não consegue ler a tela, a
   pessoa confirma o que viu. O PC só fica marcado como preparado quando tudo deu certo; senão, a faixa diz o motivo.
4. **Sessões no PC preparado.** Os argumentos extras que pulam permissões ou mudam pastas e settings
   (`--dangerously-skip-permissions`, `--permission-mode`, `--add-dir`, `--settings`) ficam de fora, e uma faixa diz
   quais. Uma sessão numa worktree recebe `--add-dir` com a raiz do projeto, e o `--settings` de cada sessão nega a
   leitura das pastas das outras pessoas.
5. **Modelo novo.** Ao abrir e a cada minuto, o app compara o arquivo no disco com o modelo desta versão. Se a versão
   nova do app trouxer outro modelo, ou se o arquivo sumir ou mudar, a faixa volta a pedir **Preparar este PC**.

**O que a trava faz.** As ferramentas de arquivo do agente do Claude Code (gravar e editar) recusam qualquer pasta
fora das pastas de trabalho da sessão; o modo que pula as permissões fica desligado; a ferramenta de leitura do agente
fica sem acesso a segredos (como os arquivos `.env` e as credenciais do Claude Code) e a certificados (`.pfx`, `.p12`,
`.pem`, `.key`) na unidade da pasta base sugerida; e os comandos mais comuns de apagar, de mudar permissão de pasta e
de mandar algo para a rede pedem um "sim" antes de rodar. A skill `orq` manda o orquestrador e os workers pararem e
avisarem quando a trava recusar ou pedir "sim", sem tentar de novo por script nem pelo shell; quem responde o "sim" é a
pessoa.

**O limite.** A trava não segura um comando de shell aprovado (pela pessoa ou, no modo automático, pelo
classificador), um script em Node, Python ou PowerShell, nem a pessoa no Explorer. Vale só para o Claude Code: o Codex
e os outros agentes ficam como estão. Quem tem a senha de administrador do PC pode desfazê-la. E abrir o mesmo projeto
em dois PCs ao mesmo tempo não é seguro: o app não trava o registro entre máquinas.

## Leia antes de confiar

- **O app escreve em sessões reais.** Toda mensagem e toda tecla saem de um clique ou de uma tecla sua. A exceção são
  avisos fixos ao orquestrador (uma decisão respondida, um worker que parou, a troca de estratégia ou de modo), e só
  com ele parado e sem pedido aberto na tela.
- **As sessões abrem no seu modo de permissão do Claude Code.** O app não força "bypass". No orquestrador, o filtro de
  decisão da skill é uma instrução ao agente, não uma trava: se o seu modo for "bypass permissions", nada impede
  tecnicamente o orquestrador de fazer algo que deveria ter subido como decisão.
- **Nos workers do Claude há uma trava**, em qualquer modo: `git push`, `merge`, `rebase` e `pull`, `gh pr merge` e
  `create`, deploys (Vercel, Supabase, `npm run deploy` e `release`, `npm publish`) e as ferramentas MCP que aplicam
  migration ou disparam deploy voltam negadas, e o worker para pedindo ao orquestrador. A leitura de `.env`, `~/.ssh` e
  dos arquivos de credencial do Claude e do Codex também é negada. A trava segura acidente, não quem quer contorná-la:
  um comando montado em `node -e`, `python -c` ou num script próprio passa, e os workers do Codex e do Antigravity
  ficam fora dela.
- **OpenCode**: o app recusa abrir um worker do OpenCode em pasta com `.env`, `.pem`, `.key`, `.pfx` ou `.p12`, porque
  o grep do OpenCode não respeita o bloqueio de leitura. Só aceita modelos pagos, porque os gratuitos treinam com o que
  recebem.
- **O instalador não é assinado.** A integridade vem do `sha512` da release e do HTTPS. Veja [SECURITY.md](SECURITY.md).
- **Não copie a pasta de dados de outro PC.** `%APPDATA%\orquestrador-app` guarda caminhos absolutos dos projetos e o
  estado das sessões daquela máquina.

## Rodar a partir do código-fonte

Precisa de Node LTS (o desenvolvimento usa o 24), Git e Claude Code.

```powershell
git clone https://github.com/marcusbalbinojna-crypto/houdini.git
cd houdini\app
npm ci
node node_modules/electron/install.js   # o pacote do Electron não baixa o binário sozinho
npm run dev:isolado                      # o app numa pasta de dados própria, em %TEMP%\houdini-dev
```

- `npm run dev` usa a pasta de dados real (`%APPDATA%\orquestrador-app`) e não abre com o Houdini instalado aberto.
  `npm run dev:isolado` roda ao lado dele, com catálogo, trava e serviço de terminais próprios.
- Parar o desenvolvimento não encerra os terminais: eles seguem no serviço daquela pasta de dados.
  `npm run servico -- encerrar --dados <pasta>` encerra o que sobrou.
- Se você abrir o app de dentro de um terminal do Houdini (o de um agente, por exemplo), tire antes do ambiente
  `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL`, `ORQ_APP_FICHA`, `CLAUDECODE` e `NO_COLOR`, para o app de teste não falar com o
  instalado.
- Na primeira conversa, use **Instalar a skill**: no modo de desenvolvimento a skill vem de `plugin/skill/orq` deste
  clone.

Comandos, todos em `app/`:

```powershell
npm run check          # tipos e testes unitários (vitest e node --test)
npm run e2e            # compila e abre a janela pelo Playwright numa pasta de dados temporária (não gasta cota)
npm run aceite         # testes de aceite com o Claude Code real (gasta cota)
npm run dist           # gera dist\Houdini-Setup-<versão>.exe, sem publicar
```

| Pasta | Conteúdo |
|---|---|
| `app/src/main` | Processo principal do Electron |
| `app/src/preload` | A ponte entre o processo principal e as telas |
| `app/src/renderer` | As telas (React) |
| `app/src/shared` | O contrato e a lógica pura usados pelos dois lados |
| `app/src/servico` | O serviço de terminais, um processo separado sem Electron |
| `app/scripts` | Ganchos, statusline, release e testes de aceite |
| `plugin/skill/orq` | A skill do orquestrador: fluxo, filtro de decisão, contrato do worker e as estratégias |
| `plugin/` | O plugin do Orca (congelado) |

### Publicar uma release (mantenedor)

Em `app/`, na `main` limpa e igual a `origin/main`, com o GitHub CLI logado numa conta com escrita no repositório
(`gh auth login`) ou com `GITHUB_RELEASE_TOKEN` no terminal:

```powershell
npm run release                # sobe a versão (patch), gera o instalador e publica; ou: -- minor | major | 0.4.0
npm run release -- --ensaio    # gera o instalador sem publicar e devolve o package.json
npm run release -- --retomar   # continua uma release que parou no meio
```

O comando confere tudo antes de mudar algo (árvore limpa, `main` sincronizada, versão nova, `npm run check`), publica
a release como rascunho, confere os anexos pela API e só então cria a tag e a promove. Ele recusa um build que leve
qualquer token dentro. Os Houdinis instalados acham a versão nova em até 6 h.

## Plugin do Orca (congelado)

O `plugin/` mostra um quadro por projeto dentro do Orca. Ele está congelado: o app
cobre o que ele faz. Precisa do Orca 1.4.259 ou mais novo e deste repositório clonado:

```powershell
orca plugin dev load ./plugin --json     # mostra os acessos pedidos e um código; rode de novo com --approve <código>
```

Depois, na paleta do Orca, "Orquestrador: instalar ou atualizar a skill orq" e "Orquestrador: abrir o quadro deste
projeto". Para remover: `orca plugin dev unload ./plugin`.

## Fluxo SDD

As features do Houdini passam por um fluxo de especificação (brainstorm, requisitos, desenho, build e entrega),
descrito em [.claude/sdd/README.md](.claude/sdd/README.md).

## Licença

O Houdini é distribuído sob a [Apache License 2.0](LICENSE) (`Apache-2.0`). As pastas e os arquivos de terceiros
mantêm as licenças originais; os avisos e os textos delas estão em [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Marcas de terceiros, sem afiliação

O Houdini é um projeto independente. Ele **não é afiliado, patrocinado nem endossado** pela Anthropic, OpenAI,
Google, OpenCode, Orca, GitHub ou SideFX. Claude e Claude Code são marcas da Anthropic; OpenAI e Codex, da OpenAI;
Gemini e Antigravity, do Google; OpenCode, dos seus donos; Houdini (o software 3D) é marca da SideFX, e este app não tem
relação com ele nem com o CSS Houdini. Os logos das provedoras aparecem só para identificar qual agente roda em cada
sessão.

## Créditos

- O contrato do worker e a nota do brief da skill `orq` foram adaptados da skill
  [alethe-orchestrate](https://github.com/Kc1t/alethe-orchestrate-skill), de Kauã Miguel (MIT).
- As estratégias com workers partem dos notebooks de `managed_agents` do
  [claude-cookbooks](https://github.com/anthropics/claude-cookbooks), da Anthropic (MIT), traduzidas para workers
  locais.
- O logo do OpenCode vem de [anomalyco/opencode](https://github.com/anomalyco/opencode) (MIT).
- Os desenhos dos logos de Claude, OpenAI e Gemini vêm do [simple-icons](https://github.com/simple-icons/simple-icons)
  (CC0).
- As fontes são IBM Plex Sans, IBM Plex Sans Condensed e JetBrains Mono (SIL Open Font License 1.1).

Textos completos das licenças em [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
