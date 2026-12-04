# Roadmap da Sellora

## Status em 2026-11-07
Frontend das 7 páginas implementado em **modo demo isolado** (localStorage), cobrindo Entrega 0 e a parte de interface das Entregas 1 e 2. Lint, typecheck, 25 testes unitários e build passam; fluxos principais verificados manualmente no navegador. **Atualização 2026-11-07:** Supabase (Auth + Postgres + RLS) implementado, com o modo demo preservado. Unitários (56) e migration/RLS em PGlite passam. **Pendente:** validação no projeto Supabase real (credenciais). (E2E com Playwright e axe-core e Portfólio entregues depois; ver `docs/AI_HANDOFF.md`.)

## Entrega 0 — Fundamentos (primeira sessão) — concluída (sem sidebar: navegação superior aprovada)
Auditar repo; criar Next.js e design system; layout, rotas, página overview com dados DEMO rotulados; configurar lint, build, typecheck. Não bloquear por Supabase ainda.

## Entrega 1 — CRM utilizável — interface pronta; falta persistência real
Supabase/Auth e políticas RLS ou demo isolada provisória (feito: demo isolada); CRUD leads; filtros; detalhe; tarefas; dados persistentes; testes.

## Entrega 2 — Vendas
Pipeline persistido; propostas comerciais editáveis; conversão de lead em cliente/projeto; KPIs reais; smoke tests.

## Entrega 3 — Portfólio e operação
1 demo funcional do tipo de site que se pretende vender, 2 conceitos adicionais, polimento, deploy e documentação; iniciar prospecção manual sem esperar concluir dashboard completo.

## Sprint comercial paralelo: 15 dias
Dias 1–2: estabelecer oferta e portfólio inicial; dias 3–5: 20–30 leads reais revisados manualmente; dias 6–10: contatos individuais e follow-up; dias 11–15: propostas e fechamento. Metas de atividade são hipóteses de execução, não garantias de venda.

## Fases posteriores
Pesquisa assistida com IA; auditoria automática por ferramentas legítimas; geração de briefings/propostas; criação de websites com skills; aprovação humana antes de envio/pagamento/publicação.
