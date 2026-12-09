# Bateria ao vivo do houdini-computer (09/12/2026)

Rodada na tela do Marcus, com o agente (Claude) no papel de quem usa o MCP: captura, olha a imagem, decide onde
clicar, clica, confere com nova captura. Uma sessão MCP só do começo ao fim (`bateria/rodar.mjs`), servidor com
`HOUDINI_COMPUTER_MOUSE=1` e **sem** `HOUDINI_COMPUTER_SYSTEM_SHORTCUTS`. ~1 s de pausa entre ações.

Tempo = ida e volta da chamada MCP medida no cliente (inclui o `tela.ps1` ou o runtime). Capturas e o registro
(`log/bateria/passos.jsonl`, 104 chamadas) ficam fora do git.

Monitores: 0 = 2560x1600 a 150% (principal), 1 = 1920x1080 a 100%. Antes da bateria não havia `notepad`,
`CalculatorApp` nem `EXCEL` abertos; a Steam estava aberta; o Domínio não.

## Resumo

| # | Cenário | Situação |
|---|---|---|
| 1 | Página de teste local (Vivaldi) | Rodado. Tudo certo; o arrasto falhou na 1ª tentativa por defeito **da página**, corrigido |
| 2 | Bloco de Notas novo | Rodado. Tudo certo, inclusive `method: "keys"` |
| 3 | Calculadora | Rodado. 1ª tentativa deu 88.963 (dois "1" a mais vindos de fora); 2ª deu 963. `launch_app calc` responde erro mesmo abrindo |
| 4 | Excel, pasta nova | Rodado. Tudo certo; um clique em A4 sem efeito aparente, repetido |
| 5 | Steam (só leitura) | Rodado. Estado da Nuvem do Oblivion Remastered: **Atualizada** |
| 6 | Domínio (só leitura) | **Pulado: não aberto** (nem processo nem janela com "Domínio") |
| 7 | Acessibilidade vs captura | Rodado na Calculadora. Clique: empate (~205 vs ~218 ms). Leitura: captura 40 ms, árvore 357–735 ms |
| 8 | Apps desconhecidos (pedido do Marcus no meio da bateria) | Rodado. Paint (a pedido, logo do Houdini no lugar da casa, com formas e depois com o pincel), Explorador (36 pastas, certo), Mapa de Caracteres (ç = U+00E7). Achou e corrigiu um defeito do `tela.ps1` no arrasto |

## 1. Página de teste local

`bateria/pagina.html` aberta com `start "" pagina.html` no navegador padrão (Vivaldi, já aberto: virou aba nova).
Janela 100% à vista, captura de janela com escala 0,5422.

| Passo | O que fez | Método | Tempo | Resultado | Como conferiu |
|---|---|---|---|---|---|
| 1.0 | Acha a janela e captura | `list_windows` + `screen_capture app` | 720 + 1.167 ms (1ª captura abre o `tela.ps1`) | ok | imagem |
| 1.1 | Clica no campo Nome | `screen_click` | 231 ms | ok | — |
| 1.2 | Escreve "Ação rápida: coração, pão e maçã" | `screen_type` (cola) + `screenshot` | 1.143 ms (614 no `tela.ps1`) | ok, acentos certos, área de transferência restaurada | captura: campo e linha `nome =` |
| 1.3 | Marca a caixa | `screen_click` | 201 ms | ok | captura: `aceito = sim` |
| 1.4 | Abre o select | `screen_click` + `screenshot` | 714 ms | ok, lista aberta | captura |
| 1.5 | Escolhe "Verde" | `screen_click` (no popup do select, outra janela do Vivaldi) | 203 ms | ok | captura: `cor = Verde` |
| 1.6 | Clica 3 vezes no botão | `screen_click` x3 | 198 / 207 / 196 ms | ok | captura: "Clicou 3 vezes", `clique = 3` |
| 1.8 | Arrasta Bloco A para Alvo B | `screen_drag` + `screenshot` | 1.217 ms | **falhou**: `bloco = fora` | captura |
| 1.8b | Corrige a página e recarrega | `screen_key f5` | 743 ms | ok | captura |
| 1.8c | Arrasta de novo | `screen_drag` + `screenshot` | 1.522 ms (819 no `tela.ps1`) | ok | captura: bloco dentro do alvo, `bloco = dentro do alvo` |
| 1.9 | Fecha a aba | `screen_key ctrl+w` | 754 ms | ok | título da janela voltou à aba anterior do Marcus |

Por que o arrasto falhou: a página tirava o bloco do fluxo (`position: fixed`) no `pointerdown`, o Alvo B escorregava
para a esquerda e o ponto de soltura caía fora dele. O `screen_drag` estava certo. A página passou a mover o bloco com
`transform`. O recarregamento zerou o formulário, então a captura final mostra só o arrasto; o resto já tinha sido
conferido antes (passo 1.7).

## 2. Bloco de Notas novo

`launch_app notepad` abriu uma janela nova, com uma aba vazia, no monitor 1 e **0% à vista** (atrás de outras).

| Passo | O que fez | Método | Tempo | Resultado | Como conferiu |
|---|---|---|---|---|---|
| 2.0 | Abre e captura | `launch_app` + `list_windows` + `screen_capture` | 333 + 66 + 134 ms | ok, captura por `PrintWindow` | imagem |
| 2.1 | Clica no texto | `screen_click` | 333 ms | ok, janela subiu por `setforeground` | — |
| 2.2 | Cola parágrafo de 149 caracteres com acentos | `screen_type` (cola) + `screenshot` | 1.144 ms | ok | captura: texto idêntico, "149 caracteres" |
| 2.3 | Duplo clique em "página" | `screen_click click_count: 2` | 214 ms | ok, palavra selecionada | zoom (`region`) de 700x30, 18 ms |
| 2.4 | Troca por "planilha" | `screen_type` (cola) | 619 ms | ok | zoom |
| 2.5 | Desfaz | `screen_key ctrl+z` | 159 ms | ok, "página" de volta e selecionada | zoom |
| 2.4b | Troca de novo, tecla a tecla | `screen_type method: "keys"` | 294 ms | ok (só ASCII; ver nota) | zoom |
| 2.5b | Desfaz | `screen_key ctrl+z` | 163 ms | ok | zoom |
| 2.6 | Limpa | `screen_key ctrl+a` + `delete` | 165 + 597 ms | ok, título "Sem título" | zoom vazio |
| 2.7 | Fecha pelo X | `screen_click` | 199 ms | ok, sem pergunta de salvar | `list_windows` → `appNotFound`; sem processo `notepad` |

Nota: no `RESULTADO.md`, `method: "keys"` trocava caracteres. Aqui "planilha" saiu certo, mas a palavra é curta e só
ASCII; não muda a recomendação de colar por padrão.

## 3. Calculadora

| Passo | O que fez | Método | Tempo | Resultado | Como conferiu |
|---|---|---|---|---|---|
| 3.0 | Abre | `launch_app calc` | **10.202 ms, erro** `app_launch_failed` | a Calculadora **abriu** | `list_windows "Calculadora"` (83 ms): janela do `ApplicationFrameHost` |
| 3.1 | Captura | `screen_capture window_id` | 39 ms | ok, 0% à vista, `PrintWindow` | imagem: visor 0 |
| 3.2 | 1 2 5 × 8 − 3 7 = | `screen_click` x9 | 195–251 ms cada (1.848 ms no total) | **errado: 89000 − 37 = 88.963** | captura |
| 3.2b | C, e a mesma sequência | `screen_click` x10 | 191–252 ms cada (1.859 ms nos 9) | ok: **1000 − 37 = 963** | captura |
| 3.4 | Confere pela acessibilidade | `get_app_state` | 735 ms | "A exibição é 963", "Expression é 1000 Menos ( 37=" | árvore |
| 3.5 | Fecha pelo X | `screen_click` | 219 ms | ok | sem processo `CalculatorApp` |

Os dois erros:

- **`launch_app calc`:** o `calc.exe` entrega para o `CalculatorApp` (UWP) e sai; o runtime do Orca espera 10 s e
  responde que o processo saiu. A janela fica no `ApplicationFrameHost`, então `list_windows "CalculatorApp"` não acha
  nada; por título ("Calculadora") acha. Limite do runtime com apps UWP, não do servidor. Registrado; não mexi no
  `runtime.ps1`.
- **88.963 na 1ª tentativa:** a entrada virou `11125 × 8`, ou seja, dois "1" a mais. O registro mostra um clique só no
  botão 1 (o primeiro, que subiu a janela por `setforeground`); a subida do `tela.ps1` não manda tecla nenhuma
  (conferi o código). No mesmo minuto o título do Vivaldi mudou para outra página, sinal de que o Marcus usava o PC.
  Hipótese mais provável: **teclas do Marcus** caíram na Calculadora quando ela tomou o foco. Não confirmei. A 2ª
  tentativa, com a janela já na frente, deu certo.

## 4. Excel, pasta nova

`launch_app excel` (não havia Excel aberto) abriu a tela inicial, 0% à vista (o Houdini estava na frente).

| Passo | O que fez | Método | Tempo | Resultado | Como conferiu |
|---|---|---|---|---|---|
| 4.0 | Abre e captura | `launch_app` + `list_windows` + `screen_capture` | 738 + 42 + 139 ms | ok | imagem: tela inicial |
| 4.1 | "Pasta de trabalho em branco" | `screen_click` | 263 ms | ok, subiu por `setforeground`, "Pasta1 - Excel" | captura |
| 4.2 | Clica em A1 | `screen_click` | 208 ms | ok | — |
| 4.3 | 10, 20, 30, `=SOMA(A1:A3)`, cada um com Enter | `screen_type method: "keys"` + `screen_key enter` | 154–441 ms cada | ok | captura: A4 = 60 |
| 4.5 | Clica em A4 para ver a fórmula | `screen_click` + zoom | 223 + 17 ms | **sem efeito aparente** (zoom ainda em A5) | zoom |
| 4.6 | Seleciona A1:A4 | `screen_drag` | 798 ms | ok | captura: Soma 120, Contagem 4 |
| 4.7 | Negrito | `screen_key ctrl+n` | 159 ms | ok, botão N ativo | captura |
| 4.5b | Clica em A4 de novo | `screen_click` + `screenshot`, `wait_ms: 600` | 908 ms | ok | captura: `=SOMA(A1:A3)`, 60, A1:A4 em negrito |
| 4.9 | Fecha pelo X | `screen_click` | 219 ms | abre "Deseja salvar suas alterações?" (janela própria do Excel) | captura de janela já mostra o diálogo |
| 4.10 | "Não Salvar" | `screen_click` | 214 ms | ok, Excel fechou | sem processo `EXCEL` |

O clique 4.5 entrou (o `tela.ps1` respondeu ok, sem subida) mas o Excel não mudou a seleção; o mesmo clique, minutos
depois, funcionou. Não achei a causa; possivelmente a dica "Barra de fórmulas" que estava aberta engoliu o clique.

## 5. Steam (só leitura)

| Passo | O que fez | Método | Tempo | Resultado | Como conferiu |
|---|---|---|---|---|---|
| 5.1 | Captura da biblioteca | `screen_capture app: pid:18768` | 119 ms | ok, 0% à vista, por `PrintWindow` (Taverna do Barbabronze aberta) | imagem |
| 5.2 | Página do Oblivion Remastered | `start steam://nav/games/details/2623190` + `screen_capture` | 120 ms | ok (a Steam veio para a frente sozinha) | imagem |
| 5.3 | Lê o Estado da Nuvem | zoom `region` | 17 ms | **Estado da Nuvem: Atualizada** · última sessão 5 de dez. · 3 horas · 1/60 conquistas | zoom |

Nenhum clique na Steam. O único efeito foi a navegação pelo `steam://`, que trocou o jogo selecionado na biblioteca.

## 6. Domínio (só leitura)

**Não aberto.** `list_apps` (45 ms) não lista nada do Domínio, e não há processo com nome ou título que lembre o
Domínio. Sem captura e sem `get_app_state`.

## 7. Acessibilidade vs captura (Calculadora)

A mesma conta (C, 1 2 5 × 8 − 3 7 =) pelos dois modos, na mesma janela:

| | Modo captura (`screen_click`) | Acessibilidade (`click` por elemento) |
|---|---|---|
| Por clique | 191–252 ms (média ~206 ms) | 211–229 ms (média ~218 ms); o 1º, 289 ms |
| 9 cliques da conta | 1.848 / 1.859 ms | 1.961 ms |
| Ler o resultado | `screen_capture` da janela: 39–44 ms (e o agente lê a imagem) | `get_app_state`: 735 ms na 1ª leitura, 357 ms na 2ª, devolve o texto "A exibição é 963" |
| Mouse da pessoa | Mexe (ponteiro fica no último botão) | Não mexe (`delivery background`) |
| Resultado | 963 | 963 |

Na Calculadora, que tem árvore pequena (60 nós), clicar custa o mesmo nos dois modos. A diferença está na leitura:
a captura é 10 a 20 vezes mais rápida, mas a árvore dá o número como texto, sem depender de ler pixels. Em app com
árvore grande (Excel, 1.200+ nós e 7 a 9 s por leitura, ver `RESULTADO.md`) a conta vira a favor da captura.

## 8. Apps desconhecidos

Pedido do Marcus durante a bateria: o agente recebe só o objetivo, sem roteiro de onde clicar, e descobre a interface
pelas capturas. Em sessões novas do `rodar.mjs` (a do meio só para carregar o `tela.ps1` corrigido). Antes: duas
janelas do Explorador do Marcus (Início e Downloads) e as Configurações dele abertas, por isso o terceiro app foi o
Mapa de Caracteres e não as Configurações.

### 8a. Paint

O objetivo era uma casa; no meio, o Marcus trocou por **"desenhe a logo do Houdini"** e depois **"faça com o
pincel"**. A logo foi lida de `app/resources/logo/houdini-icone.png` (coelho saindo da cartola, piscando, com varinha).

| Etapa | Capturas | Cliques | Arrastos | Teclas | Tempo das chamadas | Erros e recuperação |
|---|---|---|---|---|---|---|
| Abrir, achar as ferramentas, fechar sem salvar | 3 | 4 | 1 | — | 7,4 s | O 1º arrasto (retângulo da casa) **não desenhou nada**: defeito do `tela.ps1`, corrigido (abaixo) |
| Logo com formas (elipses, linhas, triângulo, balde) | 4 | 32 | 17 | — | 20,7 s | O balde do fundo vazou para dentro da varinha (pontas abertas) e ela sumiu; refeita em branco com 5 linhas encostadas. A ponta verde ficou só no contorno; pintada depois |
| Logo com o pincel, à mão livre | 3 | 3 | 144 | 2 (limpar a tela) | 107,5 s | Nenhum. Curvas em polilinha de 8 a 24 segmentos; 110 s só nos traços |

O `screen_drag` faz uma reta por chamada (~0,75 s cada). Desenho livre vira dezenas de chamadas; um arrasto com
vários pontos numa chamada só tiraria isso, mas não fiz (não era defeito).

Fechar: X → "Deseja salvar seu trabalho?" → **Não salvar** (captura conferiu o diálogo antes).

### 8b. Explorador de Arquivos: quantas pastas há em `Documentos\Projetos`

Janela nova aberta com `Start-Process explorer.exe` (o `launch_app explorer` devolveria o processo do shell, que já
existe). A janela nova foi achada pelo `HWND` que não estava na lista anterior.

| Passo | Método | Resultado |
|---|---|---|
| Captura (31% à vista, `PrintWindow`) | `screen_capture window_id` | tela Início |
| "Documentos" no painel esquerdo | `screen_click` (subiu a janela) | Documentos, 47 itens |
| Duplo clique em "Projetos" | `screen_click click_count: 2` | Projetos, "39 itens" |
| Rola até o fim | `screen_scroll` + `screenshot` | os 3 últimos são arquivos (`.zip`, `.bat`, `.ps1`) |
| Fecha pelo X | `screen_click` | sobraram só as 2 janelas do Marcus |

3 capturas, 3 cliques, 1 rolagem, 2,3 s. Resposta do agente: **36 pastas** (39 itens − 3 arquivos). Conferido por
`Get-ChildItem -Force`: 36 pastas, 3 arquivos, nenhum oculto. Sem erro. A armadilha era o "39 itens" da barra de
status, que conta arquivos junto.

### 8c. Mapa de Caracteres: código Unicode do "ç"

`launch_app charmap` (1,2 s) → captura → clique no "ç" da grade (só seleciona) → captura. 2 capturas, 2 cliques
(um deles para fechar), 1,7 s. Resposta: **U+00E7, "Letra Latina Minúscula cê-cedilha", Alt+0231** (dica e barra de
status). O campo "Caracteres a serem copiados" ficou vazio; nada foi copiado nem alterado. Sem erro.

## O que falhou e o que corrigi

| Falha | Causa | O que fiz |
|---|---|---|
| Arrasto 1.8 | Defeito da página de teste (`position: fixed` mudava o layout) | Corrigi `bateria/pagina.html` (`transform`); repeti, ok |
| `launch_app calc` | `calc.exe` entrega para o app UWP e sai; o runtime espera 10 s e responde erro | Registrado. É do `runtime.ps1` do Orca; fora do servidor e do `tela.ps1` |
| Conta 3.2 deu 88.963 | Dois "1" a mais, de fora do clique; provável teclado do Marcus durante a troca de foco | Repeti, ok. Nada a corrigir no protótipo |
| Clique 4.5 sem efeito | Não identificada | Repeti, ok |
| Arrasto no Paint não desenhava (8a) | **Defeito do `tela.ps1`**: o ponteiro andava por `SetCursorPos` + um evento de movimento relativo de 0,0. O Chromium aceita; o Paint novo (entrada por ponteiro) descarta o 0,0 e via apertar e soltar no mesmo ponto | Corrigi (abaixo); repeti, ok |

**Correção no `tela.ps1`:** função nova `MoverPara`, que manda o movimento como evento **absoluto** na área de
trabalho virtual (`MOUSEEVENTF_MOVE | ABSOLUTE | VIRTUALDESK`, coordenada normalizada em 0–65535) e depois
`SetCursorPos` no ponto exato, para corrigir o arredondamento. Vale para levar o ponteiro antes de todo clique,
movimento, arrasto e rolagem, e para cada passo do arrasto. Depois dela: 161 arrastos no Paint e todos os cliques do
cenário 8 deram certo. O arrasto no Chromium (cenário 1) não foi repetido depois da correção.

Sem teste automático para isso: os testes do servidor usam o `runtime-falso.mjs` no lugar dos dois PowerShell, então
o C# do `tela.ps1` só roda no desktop. A conferência foi ao vivo, acima.
`node --test prototipos/houdini-computer/servidor.test.mjs`: 23 de 23, antes e depois da correção.

Observações que não chegaram a ser falha:

- **Coordenadas do `list_windows` no monitor 1.** O runtime deu ao Bloco de Notas `4032,174 1920x1119`, mas a janela
  tem 1270x741 pixels físicos (escala 1 na captura). O runtime trabalha em coordenadas ajustadas pelo DPI do
  monitor principal (150%), e o `tela.ps1` em pixels físicos. O modo captura não usa esses números, mas um `real_click`
  por x,y no monitor 1 pode errar o ponto. Não testei.
- **`screenshot: true` depois de uma ação com `window_id`** recaptura o alvo da última captura (aqui, um zoom), não a
  janela do `window_id`. É o comportamento documentado, mas pega de surpresa.
- **A Steam e o navegador vêm para a frente sozinhos** quando abertos por `start`, sem passar pelo servidor.

## Conclusão

**O que um agente já faz com o modo captura:** preencher formulário web (texto com acentos, caixa, select, botão,
arrasto), editar texto no Bloco de Notas (colar, selecionar com duplo clique, trocar, desfazer, limpar), operar a
Calculadora e uma planilha nova do Excel (valores, fórmula, seleção por arrasto, negrito por atalho, fechar sem
salvar respondendo o diálogo), ler o estado de um app sem tocar nele (Steam, por `PrintWindow`, mesmo coberto). Em apps que não conhecia, só com o
objetivo, achou a interface pelas capturas: desenhou a logo do Houdini no Paint (com formas e à mão livre), contou as
pastas de uma pasta pelo Explorador sem cair no "39 itens", leu um código no Mapa de Caracteres. Cada
clique custa ~200 ms, cada captura de 15 a 170 ms, e a escada de subida trouxe janelas cobertas (Bloco de Notas,
Calculadora, Excel) sem falhar. Todas as conferências por captura bateram com a acessibilidade quando havia as duas.

**O que ainda não:**

- **Dividir o PC com a pessoa.** Quando o agente traz uma janela para a frente, o que a pessoa digita naquele instante
  pode cair na janela do agente (provável causa do 88.963). O `tela.ps1` protege o lado do agente (não digita se a
  janela da frente mudou), não o da pessoa. Para uso real, o agente precisa conferir cada resultado (como fez aqui)
  ou trabalhar quando a pessoa não está digitando.
- **Abrir apps UWP** pelo `launch_app` (Calculadora e afins): abre, mas responde erro depois de 10 s, e a janela fica
  sob o `ApplicationFrameHost`.
- **Domínio:** continua sem teste (não estava aberto).
- **Cliques que somem** (4.5): raros, mas existem; só a conferência por captura os pega.
- **Desenho livre é lento:** cada reta é uma chamada de ~0,75 s; a logo à mão livre levou 144 arrastos e ~110 s.
- **Ferramentas que mudam de estado sozinhas** (Paint: forma selecionada até trocar de ferramenta, balde que vaza):
  o agente só percebe na captura seguinte. Conferir depois de cada etapa, não só no fim.
