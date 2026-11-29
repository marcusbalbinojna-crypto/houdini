# Mix-2 refinada pelo Codex

Imagens geradas com a ferramenta integrada de geração de imagem, em três chamadas independentes, e finalizadas em 1024×1024. Todas usam fundo `#121419`, cartola `#ece9e2` e coelho `#5fe3a1`.

## Prompts

- `mix-2-codex-1.png`: “Ícone quadrado refinado para o Houdini: cartola de ponta-cabeça, boca para cima e inclinada cerca de 20°, com volume semi-flat; coelho verde frontal, cabeça maior e bochechas suaves, uma orelha em pé e outra dobrada, piscando, sorriso aberto alegre, uma pata na aba e o outro braço erguido segurando uma varinha lisa. Fundo sólido #121419; curvas limpas; leitura em 32 px; sem texto, estrela, brilho ou objetos extras.”
- `mix-2-codex-2.png`: “Mesma composição e paleta, com corpo mais compacto, orelha dobrada para dentro, sorriso fechado confiante e varinha numa diagonal mais baixa. Fundo uniforme #121419; acabamento vetorial limpo; sem halo, gradiente, textura, texto, estrela ou brilho.”
- `mix-2-codex-3.png`: “Mesma composição e paleta, com sorriso travesso, sobrancelha expressiva, orelha dobrada lateralmente e braço ligeiramente flexionado com a varinha apontando para cima. Fundo uniforme #121419; poucos detalhes; sem halo, gradiente, textura, texto, estrela ou brilho.”
- `mix-2-codex-transparente.png`: edição da opção 1 pedindo preservação integral do símbolo e remoção do fundo, sem sombra, reflexo ou elementos adicionais.

Após a geração, as três opções passaram por uma edição dirigida para remover halos e variações do fundo. O acabamento local apenas redimensionou os PNGs para 1024×1024, uniformizou os tons escuros previstos para `#121419` e preservou o canal alfa da versão transparente.

## Ajuste da opção 3 — `mix-2-codex-3b`

A opção 3 foi editada a partir de `mix-2-codex-3.png` e da anotação do Marcus. A versão final acrescenta apenas o brilho branco no olho aberto, a haste escura contínua da varinha atravessando a mão e a faixa preta curva na copa da cartola. O símbolo final foi normalizado para 1024×1024; a versão sólida usa fundo uniforme `#121419`, e a versão transparente foi produzida por remoção de um fundo cromático magenta.

### Prompts usados

- Primeira edição dirigida:

  > Use case: precise-object-edit. Edit Image 1 with exactly three localized corrections: add one small crisp white circular catchlight dot near the upper part of the black pupil; connect the existing light wand tip to the raised closed hand with one continuous dark black/graphite wand shaft, visibly continuing into/through the fist so the green fingers wrap over it, with only the tip remaining light; add a solid black ribbon band around the top-hat crown immediately below the brim, curved and angled to follow the cylindrical volume and perspective. Preserve the exact clean semi-flat vector-like illustration, palette, pose, silhouette, proportions, framing, expression, eyebrow, wink, folded ear, paw on brim, arm angle, hat tilt, side shadow and solid `#121419` background. No text, annotations, arrows, new objects, stars, glow, halo, extra shadows, watermark or color shifts.

- Segunda edição, reforçando a preservação da composição:

  > Use case: precise-object-edit. Use the clean original as the edit target and the correction draft only as a detail reference. Perform a near-pixel-preserving localized edit: add one tiny white highlight dot to the open pupil; add one continuous dark `#121419`/graphite wand shaft joining the light rounded tip to the center of the raised fist, continuing behind/through it so the fingers wrap over the shaft; add one clean solid black ribbon band on the hat crown directly below the brim, following the original perspective. Do not zoom, crop, enlarge, reposition, reshape, redraw or restyle the rabbit or hat. Keep the background perfectly uniform solid `#121419` with no vignette, halo, glow, spotlight, texture or gradient. No text, arrows, annotations, stars, extra objects, watermark or new shadows.

- Fundo cromático para a versão transparente:

  > Use case: background-extraction. Replace only the entire dark outer background with a perfectly flat uniform solid `#ff00ff` chroma-key background for later removal. Preserve the rabbit, top hat, brim, black hat band, dark wand shaft, light wand tip, eye highlight, pose, scale, framing, colors, shading, edges and every symbol pixel as closely as possible. No gradient, vignette, halo, texture, lighting variation, shadow, reflection, text, watermark, arrows or annotation; do not use `#ff00ff` anywhere in the mascot.
