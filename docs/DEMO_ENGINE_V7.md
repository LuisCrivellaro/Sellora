# Sellora Demo Engine V7

Atualizado em 2026-12-07. Branch `claude/demo-engine-v7` (não mesclada). Ordem de confiança: código > testes > este documento.

## 1. O que é

O V7 monta a demo a partir de um **template completo da biblioteca** (`template-library/`), em vez de pedir à IA que escreva o site inteiro como o V6 faz. A personalização (nome, cidade, contato, Instagram e fatos confirmados) é programática. A IA entra só onde ajuda: no máximo uma chamada de texto, e só se o administrador pedir. As imagens vêm do Codex até um orçamento; o restante usa fotos licenciadas do próprio template.

O V7 **reaproveita** do V6 o pós-processamento (aviso de demonstração, `noindex`, links de WhatsApp e mapa), o QA estático e de navegador, o armazenamento imutável em `<dados>/sites/<id>`, o ZIP e a publicação. O V6 continua disponível e é o padrão da fila; o V7 só roda quando um template é escolhido em Leads › Modelos.

## 2. Arquitetura (`src/lib/demos/v7/`)

| Arquivo | Papel |
|---|---|
| `manifest.ts` | Schema do `template.json` (Zod, estrito): seções, campos de texto com limites, vagas de imagem com amostra licenciada, paletas, pares de fontes, licença, qualidade e changelog. Recusa um padrão de texto que fala em WhatsApp/telefone sem a alternativa `defaultNoPhone`. |
| `render.ts` | Linguagem de template mínima: `{{ caminho }}` (sempre escapado), `<!--@if-->/<!--@else-->/<!--@endif-->` e `<!--@each lista as item-->` com `loop.*`. Não executa código. |
| `library.ts` | Lê e valida a biblioteca. Um template com erro é recusado com o motivo e não derruba os outros. |
| `content.ts` | Fatos confirmados (`confirmedFactsSchema`), textos padrão, mescla dos textos da IA (campo a campo, com volta ao padrão) e o contexto de renderização. |
| `select.ts` | Seleção determinística com justificativa: segmento, status aprovado, licença, palavras-chave, faixa de preço, concorrente na mesma cidade (−45), uso recente e desempate estável pelo nome. |
| `build.ts` | Seções ativas conforme os dados disponíveis, briefing para o QA, prompt e schema da única chamada de texto. |
| `generator.ts` | `generateV7`: cadastro → template → textos → imagens → render + pós-processamento + QA → gravação. Tem checkpoint para retomar uma falha recuperável. |
| `decisions.ts` | Decisões do dono (aprovar, recusar, desativar, revisar) em `<dados>/templates/decisions.json`, por versão. |
| `catalog.ts` | Resumo para a tela e caminho seguro das prévias (id da biblioteca + tipo em lista fechada). |
| `preview.ts` | Site de prévia com negócio fictício ("Brasa Burger Co."), usado nos testes e nas capturas. |

**Integração:** `generation-server.ts` aceita `generator: "v7"` com o objeto `v7` (validado de novo ao executar). Rotas: `/api/demos/templates` (lista), `/api/demos/templates/[id]` (PATCH decisão) e `/api/demos/templates/[id]/preview?kind=desktop|mobile|full`, todas só no computador local. No cliente, a fila envia o pedido V7 quando o item tem `template`. A tela fica em `src/components/demos/template-library.tsx`, e a escolha do modo de texto no painel de geração.

**Armazenamento:** um site V7 grava `generator: "v6"` (o formato de armazenamento, para que ZIP, publicação, comparação e backup funcionem sem mudança) e o campo opcional `template` (`engine: "v7"`, id, versão, nome, paleta, fontes, modo de texto e se foi escolha manual). O `meta/site.json` registra `generator: "v7"`, `storageFormat: "v6"` e `templateId`, que é o que alimenta o histórico de uso por cidade.

## 3. Governança

- **Só o dono aprova.** O `template.json` empacotado nunca chega como aprovado: sem uma decisão registrada, o status efetivo é `review`, mesmo que o manifesto diga `approved`.
- A decisão vale **para a versão avaliada**. Se o template mudar de versão, ele volta a `review`.
- Licença D (paga) ou E (inadequada) não pode ser aprovada (resposta 409).
- A decisão fica nos dados do app, não na biblioteca. Um arquivo de decisões corrompido não aprova nada.
- **Seleção automática:** só usa templates aprovados. "Gerar com este template" funciona antes da aprovação, mas a demo sai como `needs_review` com o motivo.
- **Concorrentes:** o mesmo template para outro negócio do mesmo segmento na mesma cidade é penalizado. Não é proibido, porque com 5 templates isso travaria a operação.

## 4. Custo por demo

| Item | V6 | V7 (textos do template) | V7 (textos com IA) |
|---|---|---|---|
| Chamadas de texto/código | briefing + código + correções + revisão visual | 0 | 1 (só os campos do template) |
| Imagens Codex | até 3 | até `SELLORA_V7_IMAGES` (padrão 3; 0 a 12) | idem |
| Rodadas de correção | até o limite do V6 | nenhuma (defeito se corrige na biblioteca) | nenhuma |

Com `SELLORA_V7_IMAGES=0`, a demo sai sem nenhum consumo de IA (texto padrão + fotos de amostra). Os números de tokens e tempo reais do V7 **ainda não foram medidos**, porque nenhuma geração real foi feita (ver §8).

## 5. Biblioteca atual (5 templates de hamburgueria, todos v1.0.0, status `review`)

| Template | Ideia | Seções | Fontes (pares) |
|---|---|---|---|
| `smash-street` | Letreiro gigante, faixa de destaque, foto inclinada, letreiro corrido | inicio, casa, cardapio, chapa, pedir | Anton+Archivo · Bebas Neue+Familjen Grotesk |
| `gourmet-premium` | Foto escura à direita com degradê, serifa elegante | inicio, preparo, carta, salao, visita | Cormorant Garamond+Manrope · Playfair Display+Inter Tight |
| `american-retro` | Creme e cereja, foto emoldurada, xadrez, selo | inicio, classico, cardapio, acompanha, salao, pedido | Alfa Slab One+Karla · Bowlby One+Work Sans |
| `artesanal` | Kraft e terracota, sublinhado desenhado, etiqueta de papel | inicio, preparo, cardapio, mesa, casa, contato | Gloock+Instrument Sans · Fraunces+Public Sans |
| `modern-minimal` | Grade em blocos (bento), uma família tipográfica | inicio, ingredientes, cardapio, contato | Schibsted Grotesk · Manrope |

Prévias reais (Chrome, 1440 e 390 px, página inteira) ficam em `template-library/templates/hamburguerias/<id>/previews/` e aparecem em Leads › Modelos.

## 6. Registro de licenças

| Recurso | Licença | Situação |
|---|---|---|
| HTML/CSS/JS dos 5 templates | Código original escrito para o Sellora (categoria C: referências visuais só como inspiração, sem cópia) | Confirmado: nenhum código de terceiros foi copiado. |
| Fontes (17 famílias acima) | SIL Open Font License 1.1, carregadas do Google Fonts | Licença das famílias no Google Fonts. Uso comercial permitido; não se vende a fonte isolada. |
| 28 fotos de amostra (`sample/*.webp`) | Unsplash License (uso comercial sem atribuição obrigatória; não pode vender a foto sem alteração nem montar serviço concorrente) | URLs de origem em cada `template.json` (`sampleSource`). **Pendente:** conferir cada foto na página dela antes da primeira venda (fotos Unsplash+ têm outra licença; todas aqui vêm de `images.unsplash.com`). |
| Ícones | Nenhum pacote de ícones; SVG desenhado no próprio template | Sem pendência. |

**Fase 2 (pesquisa de marketplaces, kits e bibliotecas de componentes): não feita.** Nenhum template ou componente de terceiros foi comprado, baixado ou incorporado. Antes de importar qualquer um, registre aqui a licença com o link oficial.

## 7. Critérios de qualidade (Sellora Quality Score)

Um template só pode ser aprovado se:
1. Carrega sem erro de manifesto, marcador ou caminho (`library.test.ts`).
2. Passa no QA estático do V6 sem itens críticos nem corrigíveis em 4 variações (sem dados e sem telefone, sem cardápio de exemplo, com todos os fatos, nome longo) e em **todas** as combinações de paleta × fontes.
3. Passa no QA em navegador real sem bloqueios em 1440/1280/1024/768/390/360 (`SELLORA_V7_BROWSER=1`).
4. Sem telefone válido, não promete WhatsApp nem ligação.
5. O dono conferiu as prévias e registrou a decisão.

A nota de 0 a 100 (`quality.score`) só é preenchida por revisão humana ou auditoria registrada. Hoje está `null` nos 5: **nenhuma nota foi inventada.**

## 8. Testes e o que não foi testado

**Testado (2026-12-07):**
- typecheck e lint limpos; 601 testes unitários passando, 11 pulados ("live").
- V7: biblioteca, motor, decisões, catálogo, gerador de ponta a ponta com Codex/Claude/navegador simulados, servidor de geração e o pedido montado pelo cliente.
- Tela Leads › Modelos no Chrome real (`next dev` com dados isolados): 5 cards, troca desktop/celular, aprovação com confirmação, "Gerar com este template" levando à fila com o template e o modo de texto, 390 px sem rolagem lateral, sem erros no console.

**Não testado (exige o computador do dono ou gasto):**
- Uma geração V7 real com Codex (imagens) e, no modo IA, com Claude.
- O app empacotado (`desktop/build.mjs` agora copia `template-library`, mas o build do Windows não foi rodado).
- E2E completo (`npm run test:e2e`) nesta branch. O `npm run build` passou sem avisos em 2026-12-07, depois de marcar os caminhos dinâmicos da biblioteca com `turbopackIgnore`.

## 9. V6 × V7 (avaliação honesta)

| | V6 | V7 |
|---|---|---|
| Originalidade | Site único por lead | Mesmo template para vários leads (variação por paleta, fontes, textos e fotos) |
| Previsibilidade visual | Varia por geração; depende de rodadas de correção | Igual à prévia aprovada |
| Custo e tempo | Várias chamadas de IA | 0 ou 1 chamada de texto + imagens até o orçamento |
| Risco de fato inventado | Mitigado pelo QA | Menor: o texto vem do template ou de campos curtos validados |
| Escala | Limitada pelo custo por demo | Limitada pelo tamanho da biblioteca (hoje só hamburgueria) |

**Hipótese a validar com leads reais, não comprovada:** o V7 converte pelo menos tão bem quanto o V6 em hamburguerias, a um custo muito menor. Para validar: mandar demos V6 e V7 para leads parecidos e comparar a taxa de resposta, com amostra mínima de 5 por grupo (a mesma regra da conversão por segmento).

## 10. Skills de trabalho

Ficam em `.agents/skills/` (oficial), com espelho idêntico em `.claude/skills/` conferido por `src/lib/demos/v7/skills.test.ts`. São para quem desenvolve a biblioteca; o app não as usa na geração e o pacote do Windows não as inclui.

| Skill | Papel |
|---|---|
| `template-hunter` | Referências externas com licença verificada e categoria A–E, sem compra, paywall ou script desconhecido |
| `component-hunter` | Padrões de bloco (cardápio, horários, contato...) reescritos para o template, sem dependências nem rede |
| `creative-director` | Cartão de conceito que difere dos templates existentes em pelo menos três eixos |
| `template-builder` | Construção e versionamento do template até passar nos testes e no navegador |
| `demo-quality-auditor` | Bloqueios e nota proposta (0–100) com evidências, para o dono confirmar |

Ordem de uso numa expansão: `template-hunter` → `creative-director` → `template-builder` (com `component-hunter` quando faltar um bloco) → `demo-quality-auditor` → aprovação do dono.

## 11. Como criar um template novo

1. Crie a pasta `template-library/templates/<grupo>/<id>/` com `template.json`, `index.html`, `styles.css`, `script.js` (sem marcadores) e `sample/` com fotos de licença registrada.
2. Use só os caminhos do contexto de renderização (`business.*`, `copy.*`, `menu.*`, `hours.*`, `instagram`, `has.*`, `images.<id>.*`, `palette.*`, `fonts.*`, `year`, `show.<seção>`). O teste recusa caminho desconhecido.
3. Deixe os marcadores `{{WHATSAPP_LINK}}`, `{{MAPS_LINK}}` e `{{PHONE_DISPLAY}}` para o pós-processamento.
4. Animações de imagem secundária só com `transform`: a captura de página inteira do Chrome reinicia animações de opacidade e as fotos somem.
5. Rode `node scripts/run-vitest.mjs run src/lib/demos/v7`. Depois rode com `SELLORA_V7_BROWSER=1` (e `SELLORA_V7_PREVIEWS=1` para gravar as prévias).
6. Deixe `status: "review"` e `quality.score: null`; a aprovação é do dono, pela tela.
