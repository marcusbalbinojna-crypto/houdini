# Resultado do roteiro do houdini-computer

> Gerado por `node prototipos/houdini-computer/roteiro.mjs` em 2026-12-09T19:07:10.583Z (fim 2026-12-09T19:09:42.579Z). Só números e nomes de
> elementos de teste; o conteúdo das telas (abas do navegador, arquivos recentes) fica fora deste arquivo. O bruto vai
> para `log/roteiro-*.json`, fora do git.

## Números gerais

- `initialize` do servidor: 39 ms; ferramentas expostas: 15.
- Primeira chamada ao runtime (abre o PowerShell e compila o C#): 587 ms no servidor A, 1393 ms no servidor B (inclui ler a árvore).
- Tokens estimados como caracteres / 4 do texto que o agente recebe (cabeçalho + árvore).

## Por app

### Domínio

- não aberto: nada a ler (o roteiro não abre o Domínio)
- Leitura da árvore: nenhuma.
- Funcionou: nenhuma ação.
- Não funcionou: nada.

### Navegador

- vivaldi aberto (Chrome e Edge fechados; usei o navegador que estava aberto, também Chromium)
- árvore com 6 elementos; 0 links, 0 botões, 0 campos de edição visíveis na árvore
- Leitura da árvore: 1x, maior com 367 chars (~92 tokens), média de 262 ms.
- Funcionou: nenhuma ação.
- Não funcionou: nada.

### Excel

- a árvore da pasta passa de 1.200 nós e vem cortada pelo runtime
- 0 células aparecem como elementos na árvore
- fechamento: ~~fechado: pergunta de salvar respondida com "Não salvar" pelo click de segundo plano~~ (frase errada da
  versão do roteiro que rodou; corrigida à mão e no código). O que aconteceu: o `get_app_state` achou "Não Salvar", o
  `click` falhou com `appNotFound` e o Excel encerrou nos 5 s seguintes. Nenhum arquivo `Pasta1*` nem de recuperação foi
  gravado (conferido em Documentos, OneDrive, Área de Trabalho e `%APPDATA%\Microsoft\Excel`).
- Leitura da árvore: 6x, maior com 64465 chars (~16117 tokens), média de 7154 ms.
- Funcionou: `click` abrir pasta em branco (Select por UIA) (foreground); `set_value` ir para B3 pela Caixa de nome (background); `real_click` duplo clique numa célula (modo de edição) (foreground); `real_type_text` digitar na célula (SendInput) (foreground); `real_press_key` Enter (foreground); `real_drag` arrastar para selecionar células (foreground); `real_click` clique direito (menu de contexto) (foreground); `real_press_key` Esc fecha o menu (foreground).
- Não funcionou: `type_text` digitar na Barra de Fórmulas; `scroll` rolar a grade.

### Bloco de Notas

- fechamento: fechado pela janela (WM_CLOSE), sem pergunta de salvar
- Leitura da árvore: 4x, maior com 2180 chars (~545 tokens), média de 610 ms.
- Funcionou: `type_text` digitar no editor por elemento (background); `set_value` trocar o texto todo (background); `set_value` limpar antes de fechar (background).
- Não funcionou: `scroll` rolar o editor; `real_click` clique por coordenada no meio do editor; `real_type_text` digitar no foco (SendInput); `real_paste_text` colar pela área de transferência; `real_hotkey` Ctrl+A; `real_hotkey` recusa de Alt+F4 (não chega ao runtime).

## Todas as chamadas

| App | Etapa | Ferramenta | Resultado | ms | chars | tokens (chars/4) | delivery | verificação | Erro |
|---|---|---|---|---:|---:|---:|---|---|---|
| geral | primeira chamada (abre o PowerShell e compila o C#) | `list_apps` | ok | 587 | — | — | — | — |  |
| geral | recusa sem liberação (não chega ao runtime) | `real_click` | erro | 1 | — | — | — | — | real_click usa o mouse e o teclado reais, e esta sessão não foi liberada para isso (falta HOUDINI_COMPUTER_MOUSE=1 ao iniciar o servidor). Nada foi enviado. Use as ferramentas de segundo plano ou peça à pessoa para liber |
| Domínio | leitura | `—` | — | — | — | — | — | — | não aberto |
| Navegador | leitura | `list_windows` | ok | 169 | — | — | — | — |  |
| Navegador | leitura | `get_app_state` | ok | 262 | 367 | 92 | — | — |  |
| Excel | tela inicial | `get_app_state` | ok | 661 | 3776 | 944 | — | — |  |
| Excel | abrir pasta em branco (Select por UIA) | `click` | ok | 9035 | — | — | foreground | — |  |
| Excel | pasta vazia | `get_app_state` | ok | 8604 | 64443 | 16111 | — | — |  |
| Excel | ir para B3 pela Caixa de nome | `set_value` | ok | 8885 | — | — | background | verified |  |
| Excel | releitura | `get_app_state` | ok | 8800 | 64465 | 16117 | — | — |  |
| Excel | digitar na Barra de Fórmulas | `type_text` | erro | 308 | — | — | — | — | background_unavailable: element 151 accepts text only as keys, which go only to the window in front, which on Windows brings EXCEL to the front and takes the user's keyboard; nothing was sent. Ask the user before retryin |
| Excel | releitura | `get_app_state` | ok | 9033 | 64465 | 16117 | — | — |  |
| Excel | rolar a grade | `scroll` | erro | 352 | — | — | — | — | background_unavailable: nothing under element 176 scrolls down through UI Automation, so this scroll needs the real mouse wheel, which on Windows brings EXCEL to the front and moves the user's pointer; nothing was sent.  |
| Bloco de Notas | janela nova | `get_app_state` | ok | 368 | 2009 | 503 | — | — |  |
| Bloco de Notas | digitar no editor por elemento | `type_text` | ok | 441 | — | — | background | verified |  |
| Bloco de Notas | releitura | `get_app_state` | ok | 316 | 2165 | 542 | — | — |  |
| Bloco de Notas | trocar o texto todo | `set_value` | ok | 389 | — | — | background | verified |  |
| Bloco de Notas | rolar o editor | `scroll` | erro | 62 | — | — | — | — | background_unavailable: nothing under element 2 scrolls down through UI Automation, so this scroll needs the real mouse wheel, which on Windows brings Notepad to the front and moves the user's pointer; nothing was sent.  |
| Bloco de Notas | leitura (primeira chamada do servidor B) | `get_app_state` | ok | 1393 | 2180 | 545 | — | — |  |
| Bloco de Notas | clique por coordenada no meio do editor | `real_click` | erro | 1045 | — | — | — | — | window_not_focused: restoreWindow was requested but Notepad did not come to the front (Windows refused to bring it to the front); no pointer input was sent |
| Bloco de Notas | digitar no foco (SendInput) | `real_type_text` | erro | 887 | — | — | — | — | window_not_focused: keyboard input requires the target window to be focused; restoreWindow was requested but the target window is still not focused (Windows refused to bring it to the front), so nothing was sent; ask the |
| Bloco de Notas | colar pela área de transferência | `real_paste_text` | erro | 871 | — | — | — | — | window_not_focused: keyboard input requires the target window to be focused; restoreWindow was requested but the target window is still not focused (Windows refused to bring it to the front), so nothing was sent; ask the |
| Bloco de Notas | Ctrl+A | `real_hotkey` | erro | 932 | — | — | — | — | window_not_focused: keyboard input requires the target window to be focused; restoreWindow was requested but the target window is still not focused (Windows refused to bring it to the front), so nothing was sent; ask the |
| Bloco de Notas | recusa de Alt+F4 (não chega ao runtime) | `real_hotkey` | erro | 1 | — | — | — | — | 'alt+f4' é atalho de sistema (fecha a janela ou o app) e fica recusado mesmo com o mouse liberado, a menos que a sessão tenha também HOUDINI_COMPUTER_SYSTEM_SHORTCUTS=1. Nada foi enviado. |
| Bloco de Notas | releitura | `get_app_state` | ok | 361 | 2180 | 545 | — | — |  |
| Bloco de Notas | limpar antes de fechar | `set_value` | ok | 595 | — | — | background | verified |  |
| Excel | leitura | `get_app_state` | ok | 8454 | 64465 | 16117 | — | — |  |
| Excel | duplo clique numa célula (modo de edição) | `real_click` | ok | 17055 | — | — | foreground | — |  |
| Excel | digitar na célula (SendInput) | `real_type_text` | ok | 10140 | — | — | foreground | unverified |  |
| Excel | Enter | `real_press_key` | ok | 9598 | — | — | foreground | unverified |  |
| Excel | arrastar para selecionar células | `real_drag` | ok | 11792 | — | — | foreground | — |  |
| Excel | clique direito (menu de contexto) | `real_click` | ok | 8888 | — | — | foreground | — |  |
| Excel | Esc fecha o menu | `real_press_key` | ok | 8340 | — | — | foreground | unverified |  |
| Excel | limpeza | `get_app_state` | ok | 7373 | — | — | — | — |  |
| Excel | limpeza | `click` | erro | 580 | — | — | — | — | appNotFound("pid:16452") |

<!-- análise manual: o roteiro preserva o que vem abaixo desta linha -->

## Análise

O roteiro rodou uma vez, em 09/12/2026, com o PC em uso. Depois dele mudei duas coisas no `roteiro.mjs` sem rodar de
novo (para não repetir o mouse real): a segunda leitura do navegador e a frase do fechamento do Excel. A segunda leitura
do navegador foi medida à parte, só leitura (abaixo).

### Navegador (Vivaldi; Chrome e Edge estavam fechados)

- **A primeira leitura vem quase vazia** (6 elementos, 367 chars): o Chromium só monta a árvore de acessibilidade
  depois que um cliente de UI Automation aparece.
- **A partir da segunda leitura vem a página inteira:** 268 elementos, 15.983 chars (~4.000 tokens), 2,0 a 2,8 s, com
  abas, barra de endereço, links, botões, campos e tabela da página (medição à parte, duas leituras seguidas, logo
  depois do roteiro).
- Não houve ação no navegador, conforme o combinado. Dá para ler; agir numa página por UIA fica para outro teste, e
  Playwright MCP ou Claude in Chrome seguem como opção melhor para web.

### Excel

- **Leitura:** a tela inicial é pequena (3,8 mil chars), mas a pasta aberta passa de 1.200 nós e vem **cortada**
  (64 mil chars, ~16 mil tokens). A grade de células **não aparece** como elementos; o que aparece é a faixa de opções.
  Cada leitura leva **7 a 9 s**, e cada ação também, porque devolve a árvore nova.
- **Segundo plano:** funcionou abrir a "Pasta de trabalho em branco" (Select por UIA, mas o Excel veio para a frente:
  `delivery = foreground`) e ir para B3 pela Caixa de nome (`set_value`, `background`, verificado). Não funcionou digitar
  na Barra de Fórmulas (o runtime diz que ela só aceita teclas) nem rolar a grade (sem ScrollPattern).
- **Mouse real:** tudo funcionou (duplo clique por coordenada, digitar, Enter, arrastar, clique direito, Esc), porque o
  Excel já estava na frente. Cada ação levou de 8 a 17 s, quase tudo na releitura da árvore.
- **Conclusão:** para o Excel, a árvore de UIA não serve para ler nem escrever células. O caminho é outro: mouse real com
  captura de tela, ou ler e escrever o arquivo (COM ou biblioteca de planilha), que é bem mais confiável.

### Bloco de Notas

- **Segundo plano:** `type_text` e `set_value` no editor funcionaram em segundo plano, verificados, com leitura de ~0,3 a
  0,4 s e árvore de ~2 mil chars (~500 tokens). A rolagem não funcionou: o editor do Bloco de Notas do Windows 11 não
  expõe ScrollPattern.
- **Mouse real: nada chegou.** O Windows recusou trazer a janela para a frente (`window_not_focused`, regra de foreground
  do Windows contra processo em segundo plano), e o runtime não mandou nada, como deveria. A janela estava no segundo
  monitor e a frente era de outro app.
- **Recusas do servidor:** `real_click` sem a liberação e `alt+f4` com a liberação foram recusados sem chegar ao runtime,
  como esperado. Eles aparecem como "não funcionou" no resumo automático, mas são acertos.

### Domínio

- **Não estava aberto, então não foi testado.** É a lacuna principal: é o app que decide se o segundo plano estrito serve.
  Precisa de uma rodada só de leitura com o Domínio aberto.

### O que isso diz sobre o caminho A

1. **O protocolo e as proteções funcionam como prometido.** O handshake, a fila com `requestId`, as recusas do grupo
   real sem liberação e de atalho de sistema, e o "nothing was sent" do runtime quando não dá.
2. **A primeira chamada é rápida:** 0,6 s para abrir o PowerShell e compilar o C#. O Defender não reclamou com o script
   do commit 2ff1e9c.
3. **O gargalo é o tamanho da árvore,** não a inicialização. Em app grande (Excel), cada ação custa ~9 s e ~16 mil
   tokens. Para o MCP de verdade: devolver só a diferença da árvore (como o `treeDiff` do Orca), deixar a ação devolver a
   árvore só quando pedida, e aceitar `root_element_index` para ler um pedaço.
4. **O mouse real depende do Windows deixar trazer a janela para a frente.** Num agente de verdade, o clique do Marcus em
   "Permitir" no Houdini pode dar esse direito (`AllowSetForegroundWindow` a partir do app em primeiro plano). Isso
   precisa de teste no protótipo do app, porque hoje o runtime só tenta `SetForegroundWindow` e o WindowPattern.
