---
name: creative-director
description: Define a direção de arte de um template V7 novo para a Sellora (conceito, primeira tela, momento-assinatura, paletas, pares de fontes, fotografia e movimento), garantindo que ele seja claramente diferente dos templates existentes e vendável para o segmento. Use antes do template-builder, ao planejar a expansão da biblioteca para um segmento novo ou ao revisar se dois templates estão parecidos demais.
---

# Creative Director (V7)

Um template só vale a pena se um dono de negócio olhar e pensar "esse é o meu tipo de lugar". A direção de arte serve à venda, não ao portfólio.

## Entradas
- Segmento e perfis de cliente (popular, médio, premium) que faltam na biblioteca.
- Cartões do `template-hunter` (opcional).
- Templates atuais do segmento: leia o `template.json` de cada um (campos `concept`, `hero`, `heroComposition`, `signatureMoment`, `palettes`, `fonts`, `motion`).

## Regras de diferenciação
Um template novo precisa diferir dos existentes do mesmo segmento em pelo menos **três** destes eixos: arquétipo de hero, clima de cor (claro/escuro, quente/frio), categoria da fonte de destaque, ritmo das seções e momento-assinatura. Dois templates no mesmo eixo de preço e com o mesmo arquétipo de hero não entram.

Evite a estética genérica de IA: degradê roxo sem motivo, cards iguais em grade de três, ícones decorativos e frases vazias ("qualidade e excelência"). Cada escolha precisa de um motivo ligado ao negócio.

## Saída: cartão de conceito (vira campos do manifesto)
- `name`, `concept` e `description` (em uma frase cada);
- `fit.goodFor`, `fit.avoidFor`, `fit.priceTiers` e `fit.keywords`;
- `hero` (arquétipo) e `heroComposition` em desktop e celular (`mobileComposition`);
- `signatureMoment`: o detalhe que o dono vai lembrar;
- 2 a 3 `palettes` com contraste AA verificado (texto e botão);
- 2 `fonts` (pares Google Fonts OFL, com pesos);
- `imageStyle` e a especificação das vagas de imagem (assunto, luz, enquadramento);
- `motion` (calma, moderada ou expressiva) e `motionPlan`, sempre respeitando `prefers-reduced-motion`;
- seções na ordem, com o que acontece sem cada dado.

Entregue o cartão ao `template-builder` e diga qual hipótese comercial ele testa (ex.: "hamburguerias premium respondem mais a fotografia escura do que a cor sólida").
