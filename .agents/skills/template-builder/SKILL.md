---
name: template-builder
description: Constrói ou atualiza um template completo da biblioteca V7 da Sellora (template.json, index.html, styles.css, script.js, fotos de amostra e prévias) até passar nos testes de biblioteca e no QA em navegador real. Use para criar um template novo para um segmento, corrigir um defeito de template ou publicar uma nova versão.
---

# Template Builder (V7)

Fonte de verdade do formato: `src/lib/demos/v7/manifest.ts` (schema) e `src/lib/demos/v7/render.ts` (linguagem). Guia geral: `docs/DEMO_ENGINE_V7.md` §10. Exemplos completos: `template-library/templates/hamburguerias/*`.

## Antes de começar
- Tenha o cartão de conceito do `creative-director`. Sem conceito diferente dos templates existentes, não comece.
- Template novo nasce com `status: "review"` e `quality.score: null`. Nunca marque `approved`: a aprovação é do dono, pela tela Leads › Modelos.
- Mudança num template existente = nova `version` (semver) e nova entrada no topo do `changelog`. Isso devolve o template à revisão do dono, o que é intencional.

## Passos
1. **Pasta:** `template-library/templates/<grupo>/<id>/` com o `id` igual ao nome da pasta.
2. **Manifesto:** seções (a primeira com função `hero`, pelo menos uma `contato`), campos de texto com `min`/`max`/`default`/`guidance`, e `defaultNoPhone` sempre que o padrão citar WhatsApp ou telefone. Inclua os campos obrigatórios `headline`, `subheadline`, `ctaPrimary` e `message`.
3. **Imagens:** cada vaga tem `priority` (1 = a primeira que o Codex gera), especificação fotográfica e uma amostra em `sample/` com `sampleSource` e licença registrada. Prefira webp abaixo de 250 KB.
4. **HTML/CSS:**
   - use só caminhos do contexto de renderização (o teste recusa qualquer outro);
   - mantenha `{{WHATSAPP_LINK}}`, `{{MAPS_LINK}}` e `{{PHONE_DISPLAY}}` para o pós-processamento;
   - cores só por `palette.*`, fontes por `fonts.*`;
   - nada de rede além do Google Fonts.
5. **Sem dados:** todas as seções precisam funcionar sem cardápio, horários, endereço, Instagram e telefone. Sem telefone, nenhuma promessa de WhatsApp ou ligação.
6. **Testes:**
   ```bash
   node scripts/run-vitest.mjs run src/lib/demos/v7
   ```
   ```bash
   SELLORA_V7_BROWSER=1 SELLORA_V7_PREVIEWS=1 node scripts/run-vitest.mjs run src/lib/demos/v7/library.test.ts
   ```
   O segundo exige Chrome/Edge (`SELLORA_QA_BROWSER` aponta outro executável) e grava as prévias em `previews/`.
7. **Olhe as prévias** (desktop, 390 px e página inteira) antes de entregar: hero legível sobre a foto, chamada para ação na primeira tela do celular, nenhuma foto sumindo na captura.
8. Peça a auditoria ao `demo-quality-auditor` e informe ao dono que há template aguardando aprovação.

## Proibido
Copiar código de categoria C/D/E, usar foto sem licença registrada, inventar nota de qualidade, mudar o status para `approved` no arquivo ou alterar demos já geradas.
