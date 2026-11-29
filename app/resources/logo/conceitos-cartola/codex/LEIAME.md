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

## Contraste da varinha ? `mix-2-codex-3c`

O ajuste parte diretamente de `mix-2-codex-3b.png`. A haste continua grafite escura e recebeu um realce lateral fino em `#ece9e2`, da m?o at? a ponta clara. As tentativas generativas serviram para validar a dire??o do realce, mas foram descartadas porque recompuseram o enquadramento; o arquivo final preserva os pixels originais e aplica somente o realce localizado. A vers?o transparente recebeu o mesmo acabamento sobre `mix-2-codex-3b-transparente.png`.

### Prompts usados

- Primeira tentativa, com contorno claro dos dois lados e t?rmino na m?o:

  > Use case: precise-object-edit. Make one localized correction only to the magic wand. Keep the wand shaft dark black/graphite, but add a very thin, clean `#ece9e2` outline along both sides of the entire visible shaft from the raised fist to the existing light rounded tip, so the shaft reads crisply against the `#121419` background. End the wand shaft cleanly at the fist: remove only the dark shaft segment that currently extends below the fist across/behind the green arm toward the hat. Keep the existing light rounded tip unchanged. Preserve the exact pose, face, wink, eye catchlight, eyebrow, folded ear, smile, hand and fingers, arm angle, paw on brim, hat shape, black hat band, colors, shading, silhouette, scale, framing, clean semi-flat vector-like style, and perfectly uniform solid `#121419` background. Do not move, resize, crop, redraw, restyle, recolor, or alter anything except the thin light wand-shaft outline and removal of the lower shaft segment. Avoid broad glow, halo, sparkle, stars, extra objects, text, watermark, gradients, texture, vignette, new shadows, or color shifts.

- Segunda tentativa, refor?ando a preserva??o quase pixel a pixel:

  > Use case: precise-object-edit. Image 1 is the clean original and the only edit target; Image 2 is a failed draft and only a reference for the thin two-sided light outline. Perform a near-pixel-preserving localized edit on Image 1. Add a thin `#ece9e2` outline along both edges of the existing dark upper wand shaft, starting exactly at the top edge of the raised fist and ending exactly where the shaft meets the existing light rounded tip. Keep a solid dark graphite center. Remove only the existing lower wand segment below the fist, restoring the underlying green arm exactly. Keep the original 1024?1024 canvas, object position, scale, crop, silhouette, margins, rabbit, hat, colors, shading and perfectly flat uniform `#121419` background. Do not reinterpret, redraw, zoom, move, resize, rotate, reframe, relight, recolor or restyle the illustration. Avoid background halo, glow, vignette, gradient, texture, broad wand glow, hollow shaft, sparkles, stars, text, watermark, new shadows or extra objects.

- Terceira tentativa, dire??o adotada para o acabamento final:

  > Use case: precise-object-edit. Apply exactly one tiny localized change: add one narrow, crisp `#ece9e2` lateral highlight line along the left edge of the existing dark wand shaft, only from the raised fist to the existing light wand tip. The dark graphite shaft must remain fully visible and dominant; this is a subtle edge highlight, not a second wand, not a hollow outline, and not a glow. Leave the existing lower dark shaft segment below the fist unchanged. Preserve the exact 1024?1024 canvas, object position, scale, crop, margins, silhouette, pose, face, wink, eye highlight, eyebrow, ears, smile, hand and fingers, arm, paw, hat, black band, colors, shading, clean semi-flat vector-like style, and perfectly uniform flat `#121419` background. Do not change any other pixel or redraw any shape. No zoom, resize, rotation, reframing, relighting, recoloring, halo, glow, vignette, gradient, texture, sparkles, stars, text, watermark, new shadow or extra object.

O acabamento local desenhou o realce antialiasado com aproximadamente 2,5 px e n?o alterou nenhum pixel fora da regi?o da haste. Os dois PNGs finais foram mantidos em 1024?1024; a vers?o s?lida preserva o fundo uniforme `#121419`, e a transparente preserva o canal alfa original fora do realce.

## 3d (ajuste local, sem IA)

- `mix-2-codex-3d.png` e `mix-2-codex-3d-transparente.png`: a partir da 3c, a haste foi redesenhada por script (Python/Pillow) como uma barra escura com contorno claro `#ece9e2` de 4 px nos dois lados, sem cobrir a mão, a ponta nem a aba; o realce parcial da 3c foi apagado.
- Ponta refeita (mesmo arquivo 3d): cápsula clara da mesma largura do contorno da haste (26 px), emendando limpo na barra, sem o degrau e o halo da ponta gerada.
