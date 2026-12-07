---
name: demo-quality-auditor
description: Audita um template da biblioteca V7 ou uma demo V7 gerada contra os critérios do Sellora Quality Score (testes, QA estático e em navegador, verdade dos dados, mobile, acessibilidade e impacto comercial) e propõe uma nota com evidências para o dono confirmar. Use antes de pedir a aprovação de um template, ao revisar uma demo V7 marcada para revisão ou ao comparar V6 e V7.
---

# Demo Quality Auditor (V7)

Audita com evidência. A nota proposta **não** vai para o `template.json` sem a confirmação do dono; se ele confirmar, registre `quality.score`, `reviewer` ("humano" se ele revisou as capturas, "automatico" se aceitou só a auditoria), `reviewedAt` e `notes`. Isso gera uma nova versão do template.

## 1. Bloqueios (qualquer um reprova, sem nota)
```bash
node scripts/run-vitest.mjs run src/lib/demos/v7
```
```bash
SELLORA_V7_BROWSER=1 node scripts/run-vitest.mjs run src/lib/demos/v7/library.test.ts
```
- Erro de manifesto, caminho desconhecido ou amostra sem licença.
- QA estático com item crítico ou corrigível em qualquer variação ou combinação de paleta × fontes.
- Bloqueio no navegador em 1440, 1280, 1024, 768, 390 ou 360 px.
- Promessa de WhatsApp ou ligação sem telefone; preço, horário, avaliação ou prêmio inventado.

## 2. Nota (0–100), cada item com a evidência (captura, linha do relatório ou teste)
| Critério | Peso | O que conferir |
|---|---|---|
| Primeira tela no celular | 20 | Nome, proposta e chamada para ação visíveis em 390 px sem rolar |
| Verdade dos dados | 15 | Só fatos confirmados; exemplos rotulados; aviso de demonstração |
| Direção de arte | 15 | Diferente dos outros templates; momento-assinatura percebido |
| Legibilidade e contraste | 15 | AA em todas as paletas; texto sobre foto legível |
| Robustez sem dados | 10 | Nome longo, sem cardápio, sem horários, sem telefone |
| Desempenho | 10 | Peso da página, imagens dimensionadas, fontes com `display=swap` |
| Acessibilidade | 10 | Foco, teclado, `alt`, hierarquia de títulos, movimento reduzido |
| Potencial comercial | 5 | Um dono do segmento reconheceria o próprio negócio? (hipótese, diga que é) |

## 3. Demo V7 gerada
Leia o `qa` e o `template` do site (`<dados>/sites/<id>/meta/`), o `diagnostics.json` (modo de texto, chamadas, fontes das imagens) e confira se o texto da IA respeitou os limites e os fatos. Uma demo com status `needs_review` só segue para o lead depois da revisão do dono.

## Saída
Veredito (reprovado, aprovável com ressalvas ou aprovável), a nota proposta com a soma por critério, o que foi medido e o que é opinião, e o que corrigir primeiro.
