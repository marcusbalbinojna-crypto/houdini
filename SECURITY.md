# Segurança

## Como reportar uma falha

Não abra uma issue pública para falha de segurança.

Use o reporte privado do GitHub: na página do repositório, aba **Security**, botão **Report a vulnerability**
(<https://github.com/marcusbalbinojna-crypto/houdini/security/advisories/new>). Só o mantenedor vê o reporte.

Ajuda muito mandar:

- a versão do Houdini (aparece na faixa de status do topo, por exemplo `v0.3.20`) e a do Windows;
- o que a falha permite fazer e em que condição;
- os passos para reproduzir, de preferência numa pasta de dados isolada (veja "Rodar a partir do código-fonte" no
  README);
- se possível, uma sugestão de correção.

Não mande conversas, transcrições, tokens nem arquivos `.credentials.json` reais. Se precisar mostrar um, troque os
valores antes.

O mantenedor responde no próprio reporte. Não há prazo garantido de resposta.

## O que conta como falha

Alguns exemplos do que interessa:

- algo que faça o app executar comando, ler arquivo ou digitar num terminal sem um clique ou tecla da pessoa;
- um jeito de um worker passar pela trava de ações irreversíveis (push, merge, deploy, migration) ou pela leitura
  negada de segredos, fora dos limites que o README já declara;
- o canal local entre os agentes e o app (o pipe nomeado do serviço de terminais) aceitando um processo que não é um
  agente aberto pelo app;
- dado da pessoa (conversa, caminho, token) saindo da máquina;
- o updater aceitando um instalador que não seja o publicado na release.

O README já declara, na seção "Leia antes de confiar", limites conhecidos (por exemplo, que a trava dos workers segura
acidente e não quem quer contorná-la). Reportes que só repetem esses limites ajudam pouco, mas um jeito novo de
explorá-los é bem-vindo.

## O instalador não é assinado

O `Houdini-Setup-<versão>.exe` **não tem assinatura de código**. Por isso:

- o Windows pode mostrar o aviso do SmartScreen ("O Windows protegeu o computador") ao rodá-lo; para seguir, é preciso
  clicar em **Mais informações** e **Executar assim mesmo**;
- o updater do app não confere assinatura (`verifyUpdateCodeSignature: false`). A integridade vem do `sha512` gravado
  no `latest.yml` de cada release e do HTTPS do GitHub.

Baixe o instalador só da página de releases deste repositório. Para conferir um instalador baixado à mão, compare o
`sha512` dele com o do `latest.yml` da mesma release (o README mostra o comando).

## Versões com suporte

Só a última release recebe correção. O app se atualiza sozinho pelas releases deste repositório, com o clique da
pessoa.
