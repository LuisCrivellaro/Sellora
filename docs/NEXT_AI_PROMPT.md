# Prompt para a próxima IA (Sellora)

Copie tudo abaixo para a próxima sessão.

---

Você está assumindo o projeto **Sellora** já em andamento: uma central desktop (Electron + Next.js local) de prospecção, auditoria de sites, geração de demos, CRM, propostas, projetos e financeiro, para uma operação solo que vende sites a estabelecimentos locais. **Não comece do zero, não reconstrua e não refaça o que está concluído.** Preserve arquitetura, identidade visual, dados e funcionalidades existentes.

Autorizações: implementar, testar, commit e push **somente** na branch `feat/cloud-3d`, trabalhando de forma contínua e autônoma, sem pedir aprovação a cada passo. Proibido sem autorização explícita: merge ou push no `main`, force push, deploy ou publicação definitiva, contratar serviços ou APIs pagas, consumir serviço pago, enviar mensagens a leads, excluir dados permanentemente.

## 1. Recuperar o estado real
- Repositório: https://github.com/LuisCrivellaro/Sellora, branch `feat/cloud-3d`. Use o commit mais recente do remoto; hashes em documentos são referência.
- Com o projeto já clonado: `git status`, `git branch --show-current`, `git fetch origin`, `git pull --ff-only origin feat/cloud-3d` (preserve alterações locais; nunca `reset --hard`/`clean -fd`). Senão: `git clone --branch feat/cloud-3d https://github.com/LuisCrivellaro/Sellora.git`.
- Leia: `CLAUDE.md`, `docs/AI_HANDOFF.md` (seção "Plano de evolução" no topo), `docs/DECISIONS.md` (entradas de 2026-12-03), `README.md` (seções Auditoria de sites e Backups e recuperação).
- Rode `npm ci`, `npm run doctor`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`. Em 2026-12-03, depois da 3A, tudo passava no Windows (490 testes; os 5 "live" ficam pulados). `npm run doctor` sem bloqueios (avisos esperados: Node ≠ 24, Claude Code/Codex ausentes, sem `.env.local`).

## 2. Plano (prompt mestre do proprietário, resumido)
Pilares: encontrar oportunidades → produzir soluções (demos) → converter (CRM, contato, follow-up, venda, projeto, publicação). Desktop local, usuário único, prioridade é vender mais, só soluções gratuitas ou de baixo custo, nenhuma integração simulada, diferenciar dado real × estimativa × hipótese, toda ação externa com aprovação humana.

- **Fase 0 — concluída** (commit `6d52eac`): CRM local ilegível nunca é sobrescrito; backups com SHA-256, verificação e restauração; tokens do `sellora.env` cifrados com safeStorage; descoberta de CLIs no macOS; `npm run doctor`.
- **Fase 1 — vendas (em andamento):**
  - **1A Auditoria de sites — concluída** (`src/lib/audit/`, `/api/audits`, `src/components/audit/site-audit-panel.tsx` na ficha do lead).
  - **1B Comparação antes/depois — concluída** (commit "feat: fase 1B — comparação antes/depois"): `src/lib/audit/{compare,demo-server,comparison}.ts`, `/api/comparisons`, `src/components/audit/demo-comparison-panel.tsx` na ficha do lead e na revisão da demo. Demo servida por HTTP efêmero em 127.0.0.1 (o 4G simulado vale para ela; `file://` não serviria) e liberada no filtro só por origem exata. Só itens medidos igual entram na nota e nos fatos; hospedagem e noindex ficam fora com o motivo. Detalhes: README ("Antes e depois") e DECISIONS.
  - **1C Inteligência comercial — concluída** (commit "feat: fase 1C — fila do dia"): `src/lib/metrics/daily-queue.ts` e `src/components/home/daily-queue-panel.tsx` na Home. Pontos por regra fixa com o motivo de cada um (score da prospecção lido das notas de importação, nota da auditoria, etapa, dias sem contato, demo pronta/aprovada, próxima ação), leads parados (14+ dias) e conversão por segmento só com n ≥ 5, n sempre visível. Pesos no README ("Fila do dia") e em DECISIONS.
  - **1D Follow-ups e avisos — concluída** (commit "feat: fase 1D — avisos de follow-up"): `src/lib/followups/{rules,notices,notice-state}.ts`, sino em `src/components/shell/header-actions.tsx`, cartão `src/components/settings/follow-up-rules-card.tsx` em Configurações, regras em `Settings.followUps`. Chave por fato (dispensado só volta com fato novo), um aviso por lead, toques contados na etapa atual, silenciar/desligar; nada é enviado. Detalhes no README ("Follow-ups e avisos") e em DECISIONS.
  - **1E Biblioteca de modelos — concluída** (commit "feat: fase 1E — biblioteca de modelos"): aba Leads › Modelos (`src/components/demos/model-library.tsx`, `src/lib/demos/library.ts`) com os 8 arquétipos da V6 e as demos V6 aprovadas, busca e filtros; "Usar como base" leva só hero e sequência de seções (`src/lib/demos/v6/base.ts`) pela fila, pelo pedido e pelo briefing, separado dos ajustes; originalidade intacta. Detalhes no README ("Biblioteca de modelos") e em DECISIONS.
  - **1F Provedores de IA — concluída** (commit "feat: fase 1F — provedores de IA"): interface única `TextProvider` em `src/lib/ai/` com Claude Code local (padrão) e API da Anthropic (`@anthropic-ai/sdk`) opcional; nuvem só com `SELLORA_ANTHROPIC_API_KEY` no servidor, teto mensal, teto por geração (reserva do pior caso antes de cada chamada, registro de gasto real) e confirmação de cada geração na fila; Configurações › Provedores de IA. Detalhes no README ("Provedores de IA") e em DECISIONS. Nenhuma chamada real à API foi feita.
- **Fase 2 — operação (concluída: 2A, 2B e 2C):**
  - **2A Sites vendidos — concluída** (commits "feat: fase 2A — …"): site no ar guardado no projeto (`Project.site`: domínio, provedor, status, renovação, custos), seção "Site no ar" na ficha do projeto (`src/components/projects/project-site.tsx`), custos lançados como despesas a pagar com chave de origem por período (`src/lib/sites/costs.ts`, `postSiteCosts`; índice único no Supabase pela migração `20261203120000_project_sites.sql`), aviso de renovação no sino. Publicar o site contratado não foi feito (só reaproveita os dados da publicação da demo).
  - **2B Portfólio — concluída** (commit "feat: fase 2B — portfólio"): aba Projetos › Portfólio (`src/components/projects/portfolio-tab.tsx`, `src/lib/portfolio/portfolio.ts`); só sites no ar com autorização registrada; captura pelo motor da auditoria; "Baixar index.html" (página única para hospedagem gratuita; o app não publica).
  - **2C Rentabilidade — concluída** (commit "feat: fase 2C — rentabilidade"): painel no fim do Financeiro (`src/components/finance/profitability-card.tsx`, `src/lib/metrics/profitability.ts`); realizado × previsto × estimado por projeto, cliente e mês, em cinco períodos.
- **Fase 2 — operação:** sites vendidos com domínio, provedor, URL, status de publicação, renovação e custos (lançados no financeiro sem duplicar); publicação reaproveitando `src/lib/publishing`; portfólio com consentimento do cliente e exportação estática para hospedagem gratuita; relatórios de rentabilidade (real × previsto × estimado; receita, custos, margem e lucro por cliente, projeto e período).
- **Fase 3 — EM ANDAMENTO — confiabilidade.** **3A Backups — concluída** (commit "feat: fase 3A — tela de backups completa"): retenção, espaço ocupado/livre, pastas ignoradas, filtro, baixar CRM. **Próximas, nesta ordem:** 3B logs estruturados → 3C painel de saúde → 3D testes de falha → 3E E2E → 3F Electron. Escopo original: tela de backups completa (já existe a base), logs estruturados sem segredos, painel de saúde (servidor, dados, CLIs, navegador, jobs, espaço em disco), testes de falha (sem internet, Overpass fora, CLI ausente, app fechado no meio de um job, armazenamento cheio, sessão expirada), E2E com Playwright (já é devDependency), revisão do Electron e bloqueio local opcional do app.

Para cada entrega: objetivo, arquivos, riscos, critérios de aceite, implementação, testes reais, correções, documentação (README, DECISIONS, CHANGELOG em "## Próxima atualização", AI_HANDOFF). Commits pequenos na `feat/cloud-3d`, com push a cada entrega concluída.

## 3. Ambiente e cuidados
- macOS do proprietário: Node em `~/.local/node` (PATH no `~/.zshrc`). O app Claude não lê `~/.zshrc`; sem a linha também no `~/.zprofile`, a prévia `sellora-dev` não acha o npm. Para testar no navegador do app, uma entrada temporária no `.claude/launch.json` com `/bin/zsh -ic "SELLORA_DATA_DIR=/tmp/sellora-qa/dados SELLORA_BACKUP_DIR=/tmp/sellora-qa/backups npm run dev -- --port 3104"` funciona; **nunca commite essa entrada** e remova ao terminar.
- Windows (onde 1B a 3A foram feitas): Python não está instalado (use `node -e` para scripts), Node 26 (o projeto pede 24, funciona). Para QA no navegador do app, uma entrada temporária no `.claude/launch.json` com `cmd /c "set SELLORA_DATA_DIR=<pasta>&& set SELLORA_BACKUP_DIR=<pasta>&& npm run dev -- --port 3104"` funciona, com caminhos em barra normal (`C:/...`; barras invertidas se perdem no caminho até o `cmd` e a pasta vira relativa ao repositório); **nunca commite essa entrada**. O painel do navegador do app é estreito (~390 px): para capturas de 1280×900, um script próprio com Edge headless via CDP (fora do repositório) é mais confiável.
- Windows: app empacotado (`npm run desktop:build`, `npm run release -- --id <id>` avança a versão e só roda no Windows). A versão ainda é 1.7; o CHANGELOG acumula a próxima.
- Geração de demos gasta cota das assinaturas Claude/ChatGPT: gere o mínimo e reutilize fixtures. Auditorias reais: use sites públicos (ex.: wikipedia.org), não dados pessoais.
- Não edite `next.config.ts`/`tsconfig.json` durante uma geração. Depois de `npm run build` com o dev server aberto, reinicie o dev server se a página ficar em "Carregando…".

## 4. Regra dos 90% (obrigatória)
Consulte o consumo com a ferramenta oficial (`get_usage` no app Claude); sem medidor, faça checkpoints frequentes. Ao atingir **90%** de qualquer limite (janela de 5 h ou semanal):
1. Pare de iniciar tarefas novas.
2. `git status`, `git diff --check`; commit descritivo (sem `.env`, dados de leads, `.sellora-data/`, `.sellora-backups/`, `.claw3d/`, `test-results/`, `release/`, nem a entrada temporária do `.claude/launch.json`).
3. `git push origin feat/cloud-3d` (sem force) e confirme com `git ls-remote origin refs/heads/feat/cloud-3d`. Se o push falhar por falta de credencial, peça ao proprietário para rodar o push no terminal dele.
4. Atualize `docs/AI_HANDOFF.md` (fase e entrega atuais, concluído, parcial, pendente, arquivos, testes, decisões, último commit, próxima ação exata).
5. Atualize este `docs/NEXT_AI_PROMPT.md`, autossuficiente e com esta mesma regra; commit e push de novo.
6. Entregue o prompt completo na resposta final.

Entre 80% e 85%, faça um checkpoint preventivo e não comece tarefas que impeçam um encerramento seguro.
