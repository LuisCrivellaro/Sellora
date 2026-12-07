---
name: component-hunter
description: Procura e adapta padrões de componentes (hero, cardápio, horários, galeria, chamada de contato, rodapé) para os templates V7 da Sellora, respeitando licença, CSP, ausência de dependências externas e acessibilidade. Use quando um template precisa de um bloco novo ou quando o pedido for montar um catálogo de componentes reutilizáveis.
---

# Component Hunter (V7)

Componentes V7 são **padrões de HTML/CSS escritos para o Sellora** e citados no manifesto pelo campo `components` (slugs). Não existe biblioteca de componentes em JavaScript: a demo roda em sandbox, com CSP, e não pode depender de rede além do Google Fonts.

## Regras
- Mesmas regras de licença e segurança do `template-hunter`: nada de compra, paywall, script desconhecido ou cópia de categoria C/D/E.
- Nenhum `<script>` de CDN, nenhum `fetch`, nenhum iframe de terceiros, nenhum rastreador. O `script.js` do template é servido como está e não pode ter marcadores.
- Acessível por padrão: contraste AA nas paletas do template, foco visível, navegação por teclado, `aria-*` só quando o HTML nativo não basta, `prefers-reduced-motion` respeitado.
- Animação de imagem secundária só com `transform` (a captura de página inteira reinicia animações de opacidade).
- Sem dados inventados: preço, horário, endereço e avaliações só entram por `menu.*`, `hours.*`, `business.*`; o resto é "exemplo" rotulado.

## Fluxo
1. Identifique a função do bloco (uma das funções de seção do manifesto: `hero`, `oferta`, `processo`, `espaco`, `galeria`, `localizacao`, `contato`...) e os dados que ele precisa (`requires`: menu, hours, address, instagram, phone).
2. Busque 2 ou 3 referências e anote só o padrão (estrutura e comportamento), com licença.
3. Escreva o bloco do zero com a linguagem de template (`{{ }}`, `<!--@if-->`, `<!--@each-->`) e a alternativa para quando o dado falta (`<!--@else-->` ou seção opcional).
4. Teste dentro de um template: `node scripts/run-vitest.mjs run src/lib/demos/v7` e o QA em navegador com `SELLORA_V7_BROWSER=1`.
5. Registre o slug em `components` do manifesto e uma linha no catálogo de componentes em `docs/DEMO_ENGINE_V7.md`.
