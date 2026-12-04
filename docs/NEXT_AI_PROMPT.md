# Prompt para a próxima IA (Sellora)

Copie tudo abaixo da linha para a próxima sessão (outra conta ou outro computador). Atualizado em 2026-12-04.

---

Você está assumindo o projeto **Sellora** já em andamento: uma central desktop (Electron + Next.js local) de prospecção, auditoria de sites, geração de demos, CRM, propostas, projetos e financeiro, para uma operação solo que vende sites a estabelecimentos locais. **Não comece do zero, não reconstrua e não refaça o que está concluído.** Preserve arquitetura, identidade visual, dados e funcionalidades existentes. Responda ao proprietário em português do Brasil.

Autorizações: implementar, testar, commit e push **somente** na branch `feat/cloud-3d`, trabalhando de forma contínua e autônoma, sem pedir aprovação a cada passo. Proibido sem autorização explícita **nesta sessão**: merge ou push no `main` (a autorização de 2026-12-04 valeu só para aquele merge), force push, `npm run release` (fechar versão), deploy ou publicação definitiva, contratar serviços ou APIs pagas, consumir serviço pago (inclusive gerar demo pela API da Anthropic), enviar mensagens a leads, excluir dados permanentemente. Nunca use `git reset --hard` nem `git clean -fd`.

## 1. Onde o projeto parou (2026-12-04)
- **Plano do proprietário concluído:** Fases 0, 1 (1A–1F), 2 (2A–2C) e 3 (3A–3F). Detalhes de cada uma em `docs/AI_HANDOFF.md` e `docs/DECISIONS.md`.
- **Depois do plano:** Claw3D (escritório 3D) roda por `utilityProcess` com o fusível `runAsNode` desligado e sem receber segredos; Electron 45.6.1; `npm audit --omit=dev` sem achados (os 7 restantes ficam só no electron-builder, sem correção disponível, explicados em DECISIONS); acessibilidade com axe-core em todas as telas (WCAG 2.2 AA) dentro dos E2E; E2E também contra o build de produção.
- **Instalador no lugar do portátil (versão 1.9):** o Windows recebe `release/Sellora-<versão>-Windows-x64-Instalador.exe` (por usuário, sem administrador); o app instalado abre em ~5 s (o portátil levava 28–122 s). `npm run desktop:verify-installer` instala numa pasta temporária, abre, mede e desinstala. O `main` ainda não tem essa mudança.
- **Versão 1.9 fechada e instalada** em 2026-12-04 com autorização do proprietário (`npm run release -- --id instalador-nsis-20261204`): 518 unitários, lint, typecheck, `desktop:build`, `desktop:verify` com todos os PASS. O Sellora 1.9 está instalado no computador dele em `%LOCALAPPDATA%\Programs\sellora` (entrada 1.9.0 em Aplicativos instalados, atalho "Sellora" na Área de Trabalho e no Menu Iniciar; o atalho "Sellora 1.8" do portátil foi removido; as cópias antigas em `Área de Trabalho\Sellora` ficaram para ele apagar). Aberto pelo app instalado: título "Sellora 1.9" em 7,9 s com o perfil real.
- **Versão 1.8** fechada antes, no mesmo dia (id `fases-0-3-vendas-operacao-confiabilidade-20261204`). O CHANGELOG não tem mais "## Próxima atualização": crie essa seção no topo quando houver mudança nova.
- **`main`** recebeu a `feat/cloud-3d` em 2026-12-04 (merge autorizado, commit `ecd5d92`); o que veio depois (instalador) está só na `feat/cloud-3d`. Trabalho novo continua na `feat/cloud-3d`.
- **Última verificação completa (Windows 11, Edge, Node 24/26):** 517 testes unitários (5 "live" pulados), lint, typecheck, `npm run build`, `npm run test:e2e` 35 PASS, `npm run test:e2e:prod` 35 PASS, `npm run desktop:verify` (com o Claw3D local), `desktop:verify-security` 6 PASS e `desktop:verify-config` 3 PASS no executável 1.8; com o instalador: 518 unitários, `desktop:verify`, `verify-config`, `verify-security` e `verify-installer` (3 PASS) na pasta `win-unpacked` e no app instalado em pasta temporária.

## 2. Recuperar o estado real antes de qualquer coisa
- Repositório: https://github.com/LuisCrivellaro/Sellora, branch `feat/cloud-3d`. Use o commit mais recente do remoto; hashes neste texto são referência.
- Com o projeto já clonado: `git status`, `git branch --show-current`, `git fetch origin`, `git switch feat/cloud-3d`, `git pull --ff-only origin feat/cloud-3d` (preserve alterações locais). Sem clone: `git clone --branch feat/cloud-3d https://github.com/LuisCrivellaro/Sellora.git`.
- Leia: `CLAUDE.md`, `docs/AI_HANDOFF.md` (topo e "Próxima ação exata"), `docs/DECISIONS.md` (entradas de 2026-12-03 e 2026-12-04), `README.md`.
- Rode `npm ci`, `npm run doctor`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` e relate o resultado real antes de mudar código. `npm run doctor` sem bloqueios é o esperado (avisos normais: Node ≠ 24, Claude Code/Codex ausentes, sem `.env.local`). `npm run test:e2e` precisa do Edge instalado (no macOS: `SELLORA_E2E_CHANNEL=chrome`); nunca baixe navegadores sem autorização.

## 3. O que fazer agora
Não há fase pendente no plano. Mostre ao proprietário o estado acima em poucas linhas e pergunte qual destes caminhos seguir (ou outro que ele trouxer). Não escolha sozinho os itens marcados como "decisão do proprietário".
1. **Levar a 1.9 ao `main` (decisão do proprietário).** O `main` está na 1.8; mesclar a `feat/cloud-3d` exige autorização explícita.
2. **Publicar o site contratado do cliente (decisão do proprietário).** A 2A guarda os dados do site no projeto, mas o projeto não guarda os arquivos do site final e publicar exige autorização. Se ele quiser, desenhe primeiro onde ficam os arquivos e como reaproveitar `src/lib/publishing` (Coolify/GitHub), sem publicar nada de verdade sem pedido.
3. **Validação com dados reais (o proprietário precisa participar):** modo Supabase (credenciais dele), app empacotado no dia a dia, macOS, leitor de tela real (NVDA/Narrador) e navegação só por teclado, geração paga pela API da Anthropic (só com autorização e teto).
4. **Manutenção sem decisão nova:** acompanhar Electron 46 (hoje alfa) e electron-builder 27 estável (fecha os achados restantes do `npm audit`); calibrar a Fila do dia quando houver leads reais.

Para cada entrega: objetivo, arquivos, riscos, critérios de aceite, implementação, testes reais, correções, documentação (README, DECISIONS, CHANGELOG em "## Próxima atualização", AI_HANDOFF e este arquivo). Commits pequenos na `feat/cloud-3d`, com push a cada entrega concluída. Distinga solicitado / implementado / testado / pendente e não declare teste, build ou navegação sem evidência.

## 4. Ambiente e cuidados
- macOS do proprietário: Node em `~/.local/node` (PATH no `~/.zshrc`). O app Claude não lê `~/.zshrc`; sem a linha também no `~/.zprofile`, a prévia `sellora-dev` não acha o npm. Para testar no navegador do app, uma entrada temporária no `.claude/launch.json` com `/bin/zsh -ic "SELLORA_DATA_DIR=/tmp/sellora-qa/dados SELLORA_BACKUP_DIR=/tmp/sellora-qa/backups npm run dev -- --port 3104"` funciona; **nunca commite essa entrada** e remova ao terminar.
- Windows (onde 1B a 3D foram feitas): Python não está instalado (use `node -e` para scripts), Node 26 (o projeto pede 24, funciona). Para QA no navegador do app, uma entrada temporária no `.claude/launch.json` com `cmd /c "set SELLORA_DATA_DIR=<pasta>&& set SELLORA_BACKUP_DIR=<pasta>&& npm run dev -- --port 3104"` funciona, com caminhos em barra normal (`C:/...`; barras invertidas se perdem no caminho até o `cmd` e a pasta vira relativa ao repositório); **nunca commite essa entrada**. O painel do navegador do app é estreito (~390 px): para capturas de 1280×900, um script próprio com Edge headless via CDP (fora do repositório) é mais confiável.
- Windows: app empacotado (`npm run desktop:build`, `npm run release -- --id <id>` avança a versão e só roda no Windows). A versão atual é 1.9 (fechada em 2026-12-04, instalada no computador do proprietário); crie "## Próxima atualização" no topo do CHANGELOG para as próximas mudanças. O app sai como instalador; as verificações rodam `release/win-unpacked` (abre em ~1 s) e esperam até 5 min por segurança. Como o Sellora já está instalado, `desktop:verify-installer` recusa rodar neste computador (só há uma entrada do Sellora por usuário no Windows); o `release` instala por cima com `scripts/install-app.ps1`, que pede para fechar o app antes.
- Geração de demos gasta cota das assinaturas Claude/ChatGPT: gere o mínimo e reutilize fixtures. Auditorias reais: use sites públicos (ex.: wikipedia.org), não dados pessoais.
- Não edite `next.config.ts`/`tsconfig.json` durante uma geração. Depois de `npm run build` com o dev server aberto, reinicie o dev server se a página ficar em "Carregando…".

## 5. Regra dos 90% (obrigatória)
Consulte o consumo com a ferramenta oficial (`get_usage` no app Claude); sem medidor, faça checkpoints frequentes. Ao atingir **90%** de qualquer limite (janela de 5 h ou semanal):
1. Pare de iniciar tarefas novas.
2. `git status`, `git diff --check`; commit descritivo (sem `.env`, dados de leads, `.sellora-data/`, `.sellora-backups/`, `.claw3d/`, `test-results/`, `release/`, nem a entrada temporária do `.claude/launch.json`).
3. `git push origin feat/cloud-3d` (sem force) e confirme com `git ls-remote origin refs/heads/feat/cloud-3d`. Se o push falhar por falta de credencial, peça ao proprietário para rodar o push no terminal dele.
4. Atualize `docs/AI_HANDOFF.md` (fase e entrega atuais, concluído, parcial, pendente, arquivos, testes, decisões, último commit, próxima ação exata).
5. Atualize este `docs/NEXT_AI_PROMPT.md`, autossuficiente e com esta mesma regra; commit e push de novo.
6. Entregue o prompt completo na resposta final.

Entre 80% e 85%, faça um checkpoint preventivo e não comece tarefas que impeçam um encerramento seguro.
