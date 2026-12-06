# Sellora

## Agentes independentes

- **Leads → Prospecção:** pesquisa por cidade/segmento/oportunidade, análise de presença de site, qualificação, histórico e importação deduplicada ao CRM. Não exige Claude ou Codex para pesquisar. O acompanhamento fica no shell e continua ao trocar de área.
- **Leads → Geração de Demos:** seleção individual ou em lote dos leads do CRM, fila própria, etapa por estabelecimento e controles individuais de iniciar/retomar, pausar e cancelar. O envio à fila é manual por padrão e não inicia IA. O site anterior só é substituído quando uma nova geração conclui e passa pela conferência de revisão.
- **Automação opcional:** a caixa da próxima pesquisa importa os novos leads HOT/WARM e os envia ao gerador automaticamente. A intenção é gravada por pesquisa (`demoMode`); flags antigas não ativam automação. Demos existentes, leads ganhos/perdidos e resultados descartados são preservados. O gerador usa as contas de IA configuradas e continua restrito ao aplicativo local.

Os dois módulos compartilham o CRM e a autenticação existentes, mas usam endpoints, registros de jobs, controles de cancelamento e históricos separados. Uma falha na geração não muda o resultado da pesquisa. `src/lib/agents/lead-demo-workflow.ts` coordena apenas o envio explícito entre eles. `completeProspectSearch` permanece exclusivamente responsável por salvar resultados; a opção antiga de `importProspects` foi preservada para compatibilidade, sem uso no novo fluxo. Não há migração destrutiva nem cópia de leads/demos para outro banco.

O gerador mantém execução serial de demos para respeitar recursos locais e comparar a identidade visual com os sites recém-concluídos; a pesquisa continua em paralelo. Pausar/cancelar uma demo aguarda a etapa atual, sem interromper outras tarefas. A automação de uma pesquisa é acompanhada enquanto a Sellora está aberta; ao reiniciar, pesquisas ainda disponíveis são consultadas e a fila de demos aguarda retomada manual. Não é um agendador externo. Os testes de integração usam fontes e IA simuladas, sem gastar contas nem alterar o perfil principal.

## Versão do aplicativo

### Convenção obrigatória para colaboradores e agentes

Todos os desenvolvedores, incluindo o Lipe, e todos os agentes devem usar `version.json` como fonte de verdade. A versão do produto contém dois inteiros, `major` e `minor`. O `minor` vai de 0 a 9. Depois de 1.9 vem 2.0, seguido de 2.1. Formatos como 1.10 e 1.0.1 são inválidos para o produto. Os metadados exigidos por npm e Electron são derivados com patch sempre zero.

A cada atualização concluída e validada, execute o fluxo `npm run release -- --id <identificador-da-solicitação>` para avançar uma posição e sincronizar os metadados. Use `APP_LABEL`, `APP_VERSION` e `APP_PACKAGE_VERSION` nas interfaces e integrações. O desktop deriva sua identificação do mesmo `version.json`.

Análises, execução de testes e trabalho em andamento mantêm a versão. A adoção desta convenção também preserva a versão atual. Repetir uma atualização já validada com os mesmos arquivos mantém o número existente.

Execute `npm run version:check` para conferir formato, metadados e rótulos das interfaces. Para comparar a sequência com uma base, use `npm run version:check -- --base <commit-ou-branch>`. O CI **Versionamento / Validar versionamento** executa essa checagem e seus testes em todo push e pull request, para qualquer colaborador. Ele aceita a versão atual ou exatamente a próxima, e rejeita saltos, regressões, patch independente e versões fixas espalhadas pelas interfaces.

Para impedir merges com falha, configure **Validar versionamento** como check obrigatório na proteção da branch ou no ruleset do GitHub. O workflow passa a executar após ser enviado ao repositório. A checagem somente lê os arquivos e pode ser executada durante outras alterações.

O gerador V6 usa até três imagens por demo (`SELLORA_DEMO_MAX_IMAGES`, padrão 3), cada uma com papel próprio no layout. **Pausar geração** bloqueia novos itens da fila e conclui a etapa atual antes de mostrar **Pausado**. **Retomar geração** continua o mesmo trabalho com as etapas já concluídas. Briefing, código, imagem e auditoria são salvos em checkpoints locais para retomada após reabrir o aplicativo. Uma etapa interrompida antes de ser salva pode precisar ser executada novamente.

O número exibido no rodapé e no título da janela vem de `version.json`. O instalador sai em `release/Sellora-<major>.<minor>-Windows-x64-Instalador.exe`. O atalho "Sellora" (Área de Trabalho e Menu Iniciar) abre o aplicativo instalado com o servidor local e o escritório 3D configurado no perfil do Windows.

Para concluir uma atualização, registre as mudanças em `CHANGELOG.md` sob `## Próxima atualização` e execute `npm run release -- --id <identificador-da-solicitação>`. O comando executa testes, lint, TypeScript, build e verificação do desktop em perfil isolado antes de confirmar a versão e instalar a nova versão por cima da anterior (`scripts/install-app.ps1`, instalação silenciosa só para o usuário; troca atalhos antigos do portátil pelo atalho "Sellora"). Feche a janela do Sellora para liberar a porta local usada pela verificação e para a instalação. A sequência vai de 1.0 a 1.9, seguida de 2.0. Repetir o comando com os mesmos arquivos validados mantém a versão. Uma falha restaura os metadados anteriores. npm e Electron usam um patch zero derivado da versão do produto.

Na ficha de um estabelecimento, os controles de geração afetam somente esse lead. Na tela geral de Demos, os controles abrangem a fila. Cancelar aguarda o término seguro da etapa atual e preserva a demo anterior do estabelecimento.

## Aplicativo para Windows

O instalador é gerado em `release/Sellora-<major>.<minor>-Windows-x64-Instalador.exe` (os arquivos do app ficam também em `release/win-unpacked`). Instala só para o usuário, sem pedir administrador, em `%LOCALAPPDATA%\Programs\sellora`, cria o atalho "Sellora" e abre em segundos (o antigo `.exe` portátil se descompactava a cada abertura e levava de 28 s a 2 min). Perfil, `sellora.env` e dados ficam em `%APPDATA%\sellora` e continuam valendo; desinstalar (Aplicativos instalados) não apaga esses dados. Não exige Node.js nem servidor iniciado no terminal. Versão para Windows x64, com Electron 45.6 e servidor Next embutido. O pacote local não inclui arquivos `.env`. A pesquisa OSM continua exigindo internet. O WhatsApp abre no navegador padrão; o envio continua manual. As demos continuam com links locais: compartilhar com leads exige uma hospedagem pública.

Os dados ficam no perfil local do aplicativo, separados do Opera e de outros navegadores; não sincronizam automaticamente. Configurações → Backups faz cópias automáticas e manuais do CRM e das demos em `%APPDATA%/sellora/backups`, com verificação de integridade e restauração confirmada (ver **Backups e recuperação**). Exportar JSON continua disponível para levar os registros a outro lugar. O executável pode ser movido, mas os dados permanecem no perfil do Windows. A porta local 3187 é fixa para preservar a origem do armazenamento; o servidor aceita apenas 127.0.0.1 e encerra com o aplicativo. Porta ocupada produz aviso em vez de abrir um serviço desconhecido. Uma segunda abertura traz a janela existente para frente.

Para gerar novamente: `npm ci` e `npm run desktop:build`. Para executar o pacote web preparado durante desenvolvimento: `npm run desktop:start` depois do build desktop. `release/` e `.desktop-web/` são artefatos ignorados. O build desktop habilita standalone apenas nessa execução, preservando os comandos web atuais. O aplicativo não tem assinatura digital comercial; o Windows pode exibir aviso de editor desconhecido. Não há atualização automática.

### Segurança da janela e bloqueio do app

- **Janela:** renderer sem Node (`sandbox`, `contextIsolation`, sem `nodeIntegration` nem `<webview>`). As regras valem para toda janela e todo conteúdo criado depois (`web-contents-created`): sair de `127.0.0.1:3187` é recusado, inclusive por redirecionamento; links `https` abrem no navegador do sistema; `file:`, `javascript:` e `http` de fora são negados. Permissões: só copiar texto e tela cheia, só para páginas deste computador (o app e o escritório 3D), e notificações só para a janela principal (`127.0.0.1:3187`, fora de `/sites/` e `/demo`), usadas pelo aviso opcional do sino; câmera, microfone, localização, leitura da área de transferência e dispositivos USB/HID/serial ficam negados (`desktop/policy.mjs`).
- **Executável:** fusíveis do Electron desligam `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` e `--inspect` (ninguém usa o executável como Node nem injeta código no processo principal por linha de comando), carregam o app só do `app.asar` e tiram privilégios extras de `file://`. O escritório 3D (Claw3D) roda em processos utilitários do Electron (`utilityProcess`), sem precisar do modo Node.
- **Escritório 3D sem segredos:** o Claw3D é código de terceiros; os processos dele não recebem tokens nem chaves do Sellora (`*_TOKEN`, `*_SECRET`, `*_PASSWORD`, `*_API_KEY`, chaves do Supabase), só o token próprio do adaptador local.
- **Servidor local:** todas as rotas `/api` só respondem a `localhost`/`127.0.0.1` (Host e X-Forwarded-Host) e as escritas exigem a mesma origem, o que barra páginas abertas no navegador comum (CSRF e DNS rebinding).
- **Bloqueio do app (opcional, Configurações › Bloqueio do app):** PIN de 4 a 64 caracteres pedido ao abrir o app e, se escolhido, depois de 5, 15, 30 ou 60 minutos sem uso; "Bloquear agora" no cartão e no menu do usuário; o bloqueio vale para todas as janelas. Bloqueado, o painel não é montado e o CRM não é lido. O PIN nunca é gravado: só sal e hash scrypt em `<dados>/security/app-lock.json` (no app, `%APPDATA%/sellora/demo-generator/security`); a sessão desbloqueada é um cookie de sessão assinado (some ao fechar o app, máximo 12 h), e trocar o PIN derruba as sessões abertas. Depois de 5 PINs errados, espera de 30 s que dobra até 15 min. É um bloqueio de tela, não cifra os dados: quem entra na conta do Windows ainda lê os arquivos. Esqueceu o PIN: feche o app e apague o `app-lock.json` (os dados não são afetados).
- **Verificar:** `npm run desktop:verify-security` abre a janela real do Electron em perfil temporário (depois do `npm run desktop:build`, com a porta 3187 livre) e confere navegação, redirecionamento, `window.open`, permissões, `<webview>` e renderer sem Node; o navegador do sistema é interceptado e nada é aberto. `npm run desktop:verify` testa o app empacotado (`release/win-unpacked`; `SELLORA_VERIFY_EXE` aponta para outro `Sellora.exe`). `npm run desktop:verify-installer` instala o instalador numa pasta temporária, abre o app instalado, mede a abertura e desinstala, conferindo atalhos, entrada em Aplicativos instalados e que os dados do usuário ficam intactos (recusa rodar se o Sellora já estiver instalado). `npm run desktop:verify-config` abre o app empacotado num perfil temporário com valores FALSOS e confere que os tokens do `sellora.env` ficam cifrados no arquivo, que a chave da nuvem chega ao servidor sem aparecer em resposta (nenhuma chamada paga) e o bloqueio do app de ponta a ponta.

Validação: 112 testes, lint e compilação; teste do executável empacotado com abertura, executor OSM ativo, geração de demo, fechamento/reabertura com persistência e prévia incorporada. Dependências de produção sem vulnerabilidades no npm audit desta entrega. Não houve contato com leads durante os testes.

**Sellora** é uma operação de criação de sites profissionais para estabelecimentos sem presença digital adequada. A meta inicial é fechar **a primeira venda em até 15 dias**, antes de automatizar prospecção, venda e produção.

## Objetivo da versão 0.1
Dashboard interno (uso administrativo) com CRM de leads, pipeline, histórico de contatos, tarefas de follow-up, propostas, clientes e projetos. Não é um marketplace nem uma plataforma de venda automática nesta fase.

## Público e oferta
Empresas locais de diferentes segmentos, com prioridade prática para um recorte geográfico e comercial de teste. Produtos iniciais: landing page (referência R$590), site institucional (R$990) e projeto personalizado (a partir de R$1.490). Valores são hipóteses comerciais ajustáveis. Criação cobrada uma vez; domínio, hospedagem, suporte e integrações são custos separados.

## Estratégia inicial
1. Montar 1 demonstração funcional e mais 2 conceitos claramente identificados.
2. Prospectar manualmente via pesquisa de estabelecimentos e canais comerciais públicos, respeitando privacidade e regras das plataformas.
3. Cadastrar oportunidades no CRM; registrar origem, diagnóstico, contato e próxima ação.
4. Enviar orçamento personalizado depois de revisão humana.
5. Converter lead em projeto; entregar escopo contratado e documentar aprovação.

## Stack implementada
Next.js 16.4 (App Router) · React 19.3 · TypeScript 5.9 · Tailwind CSS 4.3 · `radix-ui` (primitivos acessíveis, estilizados no padrão shadcn) · `motion` 14 · Lucide · Zod 4 · Vitest 5. Gráficos em SVG próprio (sem biblioteca). Dados reais em **Supabase** (Auth + Postgres + RLS) via `@supabase/ssr` 0.12 e `@supabase/supabase-js` 2.119, ativados só quando as variáveis existem (ver "Modo Supabase"). Decisões em `docs/DECISIONS.md`.

## Módulos do dashboard (7 destinos)
- **Home** (`/dashboard`): quatro KPIs por período (leads, contatos, propostas e vendas), evolução comercial e fontes de leads em composição 65/35; tabela de atividades recentes com busca, filtros, ordenação, paginação e acesso ao CRM. Radar de performance, pipeline e próximas ações ficam em análises complementares. Períodos 7D/30D/90D/1A atualizam os KPIs, gráfico, fontes e movimentações; comparações usam o intervalo anterior equivalente, sem percentual quando a base é zero. Vendas usam o histórico de ganho ou a aprovação de uma proposta vinculada, uma vez por lead; ganhos sem data ficam fora da contagem por período, explicados no tooltip.
- **Leads** (`/leads`): captação, origem, temperatura; CRM com busca, filtros, ordenação, seleção em lote, paginação, cadastro/edição, detalhe com score explicado, atividades e follow-ups; visão **Kanban** com arrastar e soltar e menu acessível "Mover para…"; **Importar CSV** (modelo da skill de prospecção ou planilha com nome/cidade, sem duplicar); mover para Ganho cria ou vincula o cliente sem duplicar. Aba **Prospecção IA** (`/leads?aba=prospeccao`): ver seção abaixo.
- **Clientes** (`/clientes`): evolução, segmentos, sites contratados, clientes que exigem atenção; cadastro, busca, histórico, projetos vinculados e dados comerciais.
- **Projetos** (`/projetos`): nove etapas (Briefing pendente, Briefing recebido, Planejamento, Design, Desenvolvimento, Revisão, Aprovação, Publicação, Entregue), heatmap de produção, status; checklist de tarefas (progresso = tarefas concluídas ÷ total), preview e publicação registrados.
- **Propostas** (`/propostas`): volume, valores por status, conversão; editor com pacotes, itens, escopo, desconto, prazo, revisões, validade; duplicar; sete status (Rascunho, Pronta, Enviada, Em negociação, Aprovada, Recusada, Expirada); documento imprimível/PDF pelo navegador; **Fechar venda** cria cliente, projeto e parcelas a receber de uma vez.
- **Financeiro** (`/financeiro`): todos os números saem de lançamentos e pagamentos registrados (localStorage no modo demonstração, Postgres com RLS no modo Supabase); nada é estimado. Receita contratada = contratos (projetos) não cancelados; recebimentos = só pagamentos registrados; pendentes separados em a vencer, vencidos e parciais; entradas/saídas pela data do pagamento no período (7D/30D/90D/1A). **Saldo de caixa** só aparece quando o saldo inicial é informado ("Informar saldo inicial"); sem ele a tela mostra "Movimentação líquida registrada". Comparações só com base anterior ("Sem comparação disponível"). Registrar recebimento (parcela ou avulso, forma de pagamento) e despesa (categoria, paga/a pagar), detalhes, correção com revisão, estorno com motivo, cancelamento de lançamento sem pagamento e cancelamento de contrato — tudo fica no histórico, nada é apagado.
- **Configurações** (`/configuracoes`): perfil, animações (sistema/completas/reduzidas), densidade, pacotes e padrões comerciais (validade, follow-up, condições de pagamento, entrada %, revisões), status real das integrações, exportar/restaurar/limpar dados.

### Fluxo comercial completo
Lead (cadastro manual, Prospecção IA ou CSV) → qualificação no funil → **Criar proposta** na ficha do lead → status Enviada/Em negociação (o lead acompanha no funil) → **Fechar venda** na proposta → cliente + projeto + parcelas (entrada e saldo) → **Registrar recebimento** no Financeiro → indicadores da Home. Parcelas são contas a receber: só o recebimento registrado entra no caixa. Nada é enviado nem cobrado automaticamente.

Busca global: **Ctrl/⌘ + K**. Detalhes têm deep link (`?id=`).

Navegação compartilhada em **sidebar BranchedMenu**: Visão geral, Comercial e Gestão. Fixa no desktop (264px), recolhível no tablet (76px/264px) e drawer lateral no celular, com overlay, Escape e foco contido. O header preserva busca, notificações, configurações rápidas e perfil; o item ativo acompanha a URL, refresh e histórico.

Tema **Premium Monochrome Dark**: estrutura em preto/grafite/cinza. Dashboards comerciais usam vermelho sofisticado e azul-aço, centralizados em `src/lib/visualization.ts`. Sucesso/concluído continua verde, atenção âmbar e atraso/erro vermelho de alerta. O Financeiro conserva integralmente sua paleta, com positivos verdes, negativos vermelhos e zero neutro. Layout e animações são mantidos.

## Modo demonstração (importante)
Sem Supabase configurado, os dados ficam **apenas no `localStorage` deste navegador** (chave `sellora.db.v1`): não há sincronização nem login; os backups locais estão em Configurações › Backups. Os registros iniciais são **fictícios**, identificados nas informações de modo do perfil, rodapé e Configurações. O selo foi removido da sidebar e do drawer. Em Configurações › Sistema é possível exportar JSON, restaurar a demonstração ou **começar do zero** (o selo passa a "Dados locais"). Nenhum envio de mensagem, pagamento, publicação ou integração é simulado.

## Auditoria de sites (ficha do lead)
- **Auditar site** na ficha de um lead com site cadastrado abre Chrome/Edge headless duas vezes: computador 1440×900 e celular 390×844 com 4G (150 ms, 1,6 Mbps) e CPU 4× mais lenta, sem cache. Mede LCP, CLS, TTFB, peso e número de arquivos, viewport, rolagem lateral, texto pequeno, alvos de toque, título, descrição, h1, idioma, alt, noindex, dados estruturados, Open Graph, sitemap/robots, links de WhatsApp/telefone/mapa/e-mail, chamada para ação na primeira tela do celular, HTTPS e redirecionamento, imagens quebradas, erros de JavaScript, conteúdo misto, ano do rodapé e texto de modelo.
- Cada item tem status (ok, atenção, problema, não medido), valor medido e recomendação. Notas 0–100 por categoria (Velocidade no celular, Celular e responsividade, SEO básico, Contato e conversão, Técnico e confiança) só com itens medidos; **aparência não recebe nota automática** (avalie pelas capturas). Os "fatos verificados para a abordagem" só citam o que foi medido, com o valor.
- Relatórios em `<dados>/audits/<id>/` (`report.json` + capturas WebP), incluídos nos backups. Uma auditoria por vez; rotas `/api/audits` só em localhost. A página auditada é tratada como não confiável: pedidos dela para localhost, rede interna ou esquemas não http(s) são bloqueados.
- Limitações: uma medição de laboratório, só a página inicial, sites com bloqueio de robôs podem responder diferente. Teste real opcional: `SELLORA_LIVE_AUDIT=https://www.wikipedia.org npx vitest run src/lib/audit/browser.live.test.ts`.

### Antes e depois (site atual × demo V6)
- Na ficha do lead e na revisão da demo (**Leads → Geração de Demos → Revisar**), o painel **Antes e depois** mede a demo V6 com o mesmo motor da auditoria (mesmas passagens, viewports, 4G e CPU simulados) e a coloca lado a lado com o site atual: notas, notas por categoria, capturas de computador e celular, itens que mudaram e "fatos medidos para a abordagem" para copiar.
- O "antes" é a auditoria do site cadastrado feita há até 7 dias (ou uma nova; **Medir o site atual e a demo de novo** força as duas). Sem site cadastrado, a demo é medida sozinha.
- A demo é servida por um servidor HTTP temporário em 127.0.0.1 (porta aleatória, só os arquivos do manifesto, conferidos por SHA-256, com os cabeçalhos de `/sites/`), para o 4G simulado valer também para ela. O filtro de rede libera só essa origem.
- Só itens medidos igual dos dois lados entram na nota e nos fatos. Ficam fora, com o motivo: tempo de resposta do servidor, HTTPS, domínio, sitemap, disponibilidade (dependem da hospedagem) e noindex (a demo é noindex até ser publicada). LCP e peso entram com ressalva. A demo é sempre rotulada como conceito. Item numérico que muda de faixa por menos que a margem de uma medição (LCP 0,3 s, CLS 0,03, peso 50 KB ou 10%) também fica fora: é ruído, não melhora.
- Relatórios em `<dados>/comparisons/<id>/` (incluídos nos backups); rotas `/api/comparisons` só em localhost. Teste real opcional: `SELLORA_LIVE_COMPARE=1 npx vitest run src/lib/audit/comparison.live.test.ts` (ou `=https://…` para medir também um site como "antes").

## Fila do dia e inteligência comercial (Home)
- O painel **Fila do dia**, logo abaixo dos indicadores principais da Home, ordena os leads em aberto por pontos e mostra o motivo de cada ponto (botão **Por quê**). Nada é previsão: são regras fixas sobre o que está no CRM (`src/lib/metrics/daily-queue.ts`).
- Sinais e pesos: score da Prospecção IA lido da nota de importação (25% do score; sem ele, a prioridade dá 15/10/5 e o motivo diz isso); nota da última auditoria com navegador do site do lead (`(100 − nota) × 0,2`; sem auditoria, "sem site próprio" vale 12); etapa (de 4 em Novo a 22 em Negociação); dias sem contato a partir de 3 (2 por dia, até 20) ou "ainda sem primeiro contato" (8); demo aprovada e não enviada (20) ou pronta para revisar (10); próxima ação vencida (12 + dias, até 25), para hoje (12) ou agendada para depois (−15). Cada item sugere o próximo passo (a próxima ação cadastrada, enviar a demo, primeiro contato, retomar a proposta…).
- **Leads parados:** em aberto e sem contato nem atividade há 14 dias ou mais, do mais antigo para o mais recente.
- **Conversão por segmento:** ganhos ÷ (ganhos + perdidos). A taxa só aparece com 5 ou mais leads decididos no segmento; abaixo disso aparece "amostra pequena". O n e os leads em aberto aparecem sempre.
- Se o servidor local não responder às auditorias, a fila continua sem esse sinal e avisa no cabeçalho.

## Follow-ups e avisos (sino do cabeçalho)
- O sino lista avisos derivados do CRM (`src/lib/followups/`): próxima ação do lead para hoje ou vencida, atividades com prazo (follow-ups agendados e tarefas), cadência de follow-up por etapa, proposta enviada sem resposta, projeto atrasado e falha de geração de demo registrada neste aparelho. Os avisos só lembram e levam à ficha: **o app nunca envia mensagem sozinho**.
- Regras em **Configurações › Follow-ups e avisos** (link "Regras" no sino): dias de cadência por etapa (Contatado 3, Respondeu 2, Diagnóstico 3, Proposta 3, Negociação 2), máximo de toques por etapa (3; ao atingir, o aviso pede uma decisão: outro canal, pausar com próxima ação futura ou marcar como perdido), intervalo mínimo entre toques (2 dias, vale para cadência e propostas), proposta sem resposta após 5 dias, tipos de aviso ligados ou não, silenciar por 1 ou 7 dias e desligar. Gravadas com as demais configurações (no Supabase, no JSON de `settings`, validado com padrões para dados antigos).
- Sem duplicar: cada aviso tem uma chave do fato que o gerou (ex.: lead + data do último contato). Por lead sai no máximo um aviso entre próxima ação, proposta e cadência; um follow-up agendado e vencido do lead já é o lembrete; follow-up agendado para depois ou próxima ação futura substituem a cadência. Toques = contatos registrados desde a entrada na etapa atual (inclui o contato que levou a ela).
- **Aviso pelo sistema operacional (opcional):** em Configurações › Follow-ups e avisos, "Avisar também pelo sistema operacional" (desligado por padrão; pede a permissão do sistema). Com o Sellora aberto, mesmo minimizado, só itens **urgentes novos** viram notificação: o que já estava no sino ao ligar não é avisado, cada chave avisa uma vez, no máximo 3 por vez, com 10 minutos entre lotes, e nada sai com os avisos silenciados. Clicar abre o item no app. Preferência deste computador (`sellora.notices.desktop.v1`, entra nos backups). Com o app fechado não há aviso (não existe processo em segundo plano).
- No sino: abrir marca como visto (o número some e fica só o ponto dos vencidos), **Adiar 1 dia** e **Dispensar** (some até haver fato novo, como outro contato ou nova data). Vistos, dispensados e adiados ficam neste aparelho (`sellora.notices.v1`, incluído nos backups). As pendências agregadas continuam no fim do sino.

## Biblioteca de modelos (Leads › Modelos)
- Catálogo com os 8 arquétipos de primeira tela da V6 (esquema desenhado, descrição e etiquetas) e as demos V6 **aprovadas** (captura de 1440 px, segmento, etiquetas tiradas da identidade visual: arquétipo, fundo claro/escuro, família da fonte de destaque, seções). Busca sem acento por nome, etiqueta ou segmento; filtros por tipo, segmento (restringe só as demos; arquétipos servem a qualquer um) e arquétipo. "Abrir site" abre a demo em nova aba.
- **Usar como base** leva a Geração de Demos com o aviso do modelo escolhido; os leads adicionados (ou gerados com "Gerar e preparar envio") guardam a base na fila. Só a estrutura vai para o briefing da V6: arquétipo de hero e sequência de funções de seção (`src/lib/demos/v6/base.ts`). Tipografia, paleta, imagens, título e textos são novos, e as regras de originalidade continuam com prioridade: a demo usada como base segue no histórico, então uma cópia próxima é recusada, e se o arquétipo repetir o das duas demos mais recentes o gerador escolhe outro.
- A base não é um pedido de ajuste: não exclui o próprio negócio do histórico nem pede para manter a versão anterior.

## Sites vendidos (Projetos › ficha do projeto › Site no ar)
- Cada projeto guarda o site no ar: endereço público (o mesmo campo "URL publicada" do projeto), domínio, provedor, status (Em preparação, No ar, Suspenso, Encerrado), próxima renovação, observações e os custos que você paga (hospedagem, domínio, ferramentas, terceiros, outros), cada um mensal, anual ou único, com primeiro e último vencimento.
- **Custos no financeiro sem duplicar:** a ficha lista os vencimentos até hoje + 30 dias que ainda não viraram lançamento; "Lançar no financeiro" cria despesas a pagar (sem pagamento registrado). Cada lançamento leva uma chave de origem (`site:<projeto>:<custo>:<período>`): o mesmo mês (mensal), ano (anual) ou o custo único nunca é lançado de novo, nem com clique repetido, outra aba ou mudança do dia do vencimento. Lançamento cancelado conta como decidido e não volta. Vencimentos anteriores ao "Primeiro vencimento" não são criados (ajuste a data para não lançar o que já foi pago à mão). Site encerrado para de gerar vencimentos.
- **Renovação no sino:** 30 dias antes da renovação aparece o aviso "Renovação do site" (urgente a 7 dias ou vencida); liga e desliga em Configurações › Follow-ups e avisos. Nova data = novo aviso.
- Se a demo do lead foi publicada pela Sellora (Coolify), a ficha oferece "Usar a publicação da demo" para preencher endereço e domínio; só use se ela virou o site contratado. Nada é publicado, renovado ou pago por aqui: é registro.
- Supabase: rode `20261203120000_project_sites.sql` (colunas `projects.site` e `transactions.source_key` e índice único por dono). Dados antigos recebem "sem site" e "sem origem" sozinhos.

## Site final do cliente (Projetos › ficha do projeto › Site final)
- Cada projeto guarda as versões do site entregue, numeradas e nunca regravadas. Uma versão nasce da demo V6 do lead ("Começar pela demo do lead" / "Nova versão da demo") ou de um ZIP com o site ("Importar ZIP", `index.html` na raiz ou numa pasta única, que é removida; `.DS_Store`, `__MACOSX` e afins são ignorados).
- Limites: ZIP de até 25 MB, até 300 arquivos, 15 MB por arquivo e 60 MB descompactado. Caminhos com `..`, absolutos ou tipos não permitidos são recusados.
- "Abrir prévia" serve a versão em `/site-final/<projeto>/<versão>/` em sandbox (origem opaca: o site não lê cookies, armazenamento nem rotas do Sellora; formulários e chamadas de rede ficam desligados; fontes, imagens e mapas HTTPS de fora carregam); `sobre/` abre o `index.html` da pasta.
- Checklist antes de publicar (9 itens) e a aprovação do cliente (data e como aprovou, mínimo 5 caracteres) ficam salvos por versão.
- **O Sellora não publica.** "Baixar ZIP" entrega os mesmos arquivos da versão numa pasta `site-<cliente>-v<n>`; você sobe no host que escolher (Cloudflare Pages, Netlify, hospedagem do cliente) e cola o endereço em "Conferir publicação". A conferência só libera com a aprovação salva; o Sellora baixa a página inicial e os estilos e compara byte a byte com a versão. Só "igual à versão" marca o projeto como publicado com esse endereço (em "Site no ar"); "diferente" ou "não abriu" não muda nada. Endereços locais e da rede interna são recusados.
- Os arquivos ficam em `<pasta de dados>/client-sites/<projeto>/` (`site.json` e `versions/<id>/`) e entram nos backups, que copiam a pasta de dados inteira.

## Portfólio (Projetos › Portfólio)
- Só entra site **no ar**, com endereço público e com a **autorização do cliente registrada**: resposta (Autorizado / Não autorizado / Não pedida), data e como foi obtida (ex.: "WhatsApp em 12/11, print guardado"; a prova fica fora do app). Sem autorização para o nome, o card mostra só segmento e cidade. Cada mudança de resposta fica no histórico do projeto.
- **Captura:** "Capturar o site" abre o endereço no navegador do motor da auditoria (1A) e guarda a página inicial; na base de demonstração fica desligada (endereços fictícios).
- **Exportar:** "Baixar index.html" gera uma página única (estilos e capturas embutidos, todo texto do CRM escapado, modo claro e escuro), pronta para subir no Netlify Drop, GitHub Pages ou Cloudflare Pages (gratuitos). O app não publica nada. Exportado da demonstração, o arquivo sai com a faixa "Demonstração" e `noindex`.
- A autorização mora no site do projeto (`Project.site.portfolio`, jsonb no Supabase): não precisa de migração nova.

## Rentabilidade (Financeiro › Rentabilidade)
- Receita, custos, lucro e margem em três bases, lado a lado:
  - **Realizado:** dinheiro que entrou e saiu (pagamentos registrados, pela data do pagamento; vale também para lançamento cancelado depois, como no fluxo de caixa).
  - **Previsto:** tudo o que está lançado e não cancelado, pelo valor e vencimento.
  - **Estimado:** o previsto mais o que ainda não foi lançado: o saldo de cada contrato (valor contratado − receitas lançadas no projeto), esperado no prazo do projeto ou hoje se o prazo passou, e os vencimentos programados dos custos de site que ainda não viraram despesa (em "Tudo", projetados até 12 meses à frente).
- Períodos: este mês, este ano, ano passado, próximos 12 meses e tudo. Detalhamento por projeto, cliente ou mês, na base escolhida; o nome do projeto abre o financeiro dele.
- Despesas sem projeto (ferramentas, marketing…) entram no total e na linha "Sem projeto", sem rateio entre projetos. Margem só aparece quando há receita. Recebimentos lançados sem projeto não abatem o saldo de nenhum contrato.
- Só leitura: os números vêm do financeiro e do cadastro dos projetos; não há migração nova.

## Provedores de IA (Configurações › Provedores de IA)
- **Local é o padrão:** textos, design e código das demos saem do Claude Code deste computador (assinatura, sem cobrança por uso). As imagens continuam sempre pelo Codex da conta ChatGPT; a nuvem não gera imagens.
- **Nuvem opcional e paga por uso:** API da Anthropic (Claude Sonnet 5.5 ou Opus 5.5) pela mesma interface do gerador V6 (`src/lib/ai/`), com saída estruturada validada pelos mesmos schemas. Só liga com a chave em `SELLORA_ANTHROPIC_API_KEY` (no `.env.local` ou no `sellora.env` do app, onde é cifrada; nunca vai ao navegador), teto mensal, teto por geração e a escolha "Nuvem" salva.
- **Confirmação por geração:** com a nuvem escolhida, todo item que entra na fila para em "Aguardando confirmação do custo". O painel do gerador mostra o modelo, o custo típico (gasto real das últimas gerações na nuvem; sem elas, o equivalente de API que o Claude Code informou nas gerações locais, rotulado como estimativa), o teto de cada geração, o máximo do lote e o saldo do mês. Cada item tem "Confirmar", "Gerar localmente" e "Não gerar". Uma confirmação vale para uma tentativa: "Tentar novamente" pede outra.
- **Teto de verdade:** antes de cada chamada, o servidor reserva o pior caso dela (entrada estimada por excesso, saída no limite, margem de 25% do modelo reserva) e só chama se couber no saldo da geração e do mês. O custo real (`usage` da API) é gravado em `<dados>/ai/cloud-spend.json` antes da próxima chamada; falha no meio da resposta grava o pior caso. Registro ilegível bloqueia a nuvem. Voltar para "Local" interrompe antes da próxima chamada.
- Preferências em `<dados>/ai/preferences.json` (deste computador). Preços da API conferidos em 2026-11-03 (`src/lib/ai/pricing.ts`).

## Backups e recuperação
- **Onde:** `<perfil do app>/backups` no desktop (`%APPDATA%/sellora/backups` no Windows) ou `.sellora-backups/` no desenvolvimento (`SELLORA_BACKUP_DIR` muda o local). Cada backup é uma pasta com `crm.json`, `storage.json` (chaves `sellora*` do navegador, como o histórico da prospecção), `files/` (cópia de `<dados>`: sites V6, imagens, jobs e publicações; a pasta temporária `workspace` e arquivos de credencial ficam de fora) e `manifest.json` com tamanho e SHA-256 de cada arquivo. A pasta é gravada como `.partial` e só aparece na lista quando completa.
- **Quando:** automático ao abrir o app e a cada 30 minutos com ele aberto, se vencido (padrão diário; mantém 14). Manual pelo botão. De segurança antes de restaurar um backup, restaurar a demonstração ou começar do zero; se esse backup falhar, a operação não acontece. Manuais nunca são apagados pelo app; de segurança, os 10 últimos.
- **Restaurar (modo local):** confere a integridade, cria o backup de segurança, substitui o CRM, regrava as chaves do navegador e devolve só os arquivos de demos que faltam. Arquivo existente com conteúdo diferente é mantido e listado como conflito. No modo Supabase, use **Importar dados locais (JSON)** com o `crm.json`.
- **Dados ilegíveis:** se `sellora.db.v1` não puder ser lido, o app não grava por cima. Guarda uma cópia em `sellora.db.v1.recovery.<data>`, abre vazio com a gravação pausada e oferece restaurar um backup, baixar o conteúdo original ou começar uma base nova.
- **Na tela (Configurações › Backups):** frequência do automático e quantos manter (7, 14 ou 30; os excedentes saem a cada novo automático), próximo automático, espaço ocupado e livre no disco (aviso abaixo de 1 GB ou de três backups do tamanho do último), filtro por tipo e, em cada backup, **Verificar**, **CRM** (baixa o `crm.json` de um backup íntegro, para guardar fora do computador ou importar no modo Supabase) e **Restaurar** (a confirmação mostra o CRM atual e o do backup). Pastas de gravação interrompida ou com manifesto ilegível aparecem como ignoradas; o app não as apaga.
- As rotas `/api/backups` só respondem em `localhost`/`127.0.0.1`, exigem a mesma origem para gravar e, com Supabase, sessão válida.

## Registros técnicos (logs)
- O servidor local grava um evento por linha (JSON) em `<dados>/logs/sellora-AAAA-MM-DD.jsonl` (`SELLORA_LOG_DIR` muda o local): backups criados, falhos, rotação e restauração de arquivos, falhas inesperadas da auditoria, da prospecção, da publicação e do Supabase, e tentativas de login recusadas.
- **Sem segredos:** campos com nome de segredo (token, senha, chave, cookie, authorization…) viram `[redigido]`; textos passam por filtros de Bearer, chaves `sk-…`/`ghp_…`, JWT, usuário:senha em URL, `?token=` e atribuições `…_KEY=`, e pelos valores das variáveis de ambiente secretas. E-mails ficam mascarados (`j***@dominio`). Não entram conteúdo de demos, mensagens nem dados do CRM, só identificadores.
- Mantém 14 dias e até 5 MB por dia; os logs não entram nos backups. Falha ao gravar o log nunca interrompe a operação. Leitura local em `GET /api/logs?nivel=warn&limite=100` (só `localhost`).

## Saúde do sistema (Configurações › Saúde do sistema)
- Verifica, ao abrir e pelo botão **Verificar de novo**: servidor local (versão, Node, sistema), onde fica o CRM, IA na nuvem (só se está configurada, nunca o valor), gravação na pasta de dados e na de backups (arquivo de teste gravado e apagado na hora; aponta disco cheio ou falta de permissão), backup automático atrasado, espaço livre (aviso abaixo de 1 GB, problema abaixo de 200 MB), Claude Code (login), Codex, navegador da auditoria, internet (resolução de nome do servidor do OpenStreetMap, 4 s), gerações de demos gravadas (concluídas, pausadas, interrompidas pelo fechamento do app, ilegíveis), pesquisas em andamento e erros das últimas 24 h.
- Cada item diz o que fazer quando não está ok. Abaixo, **Registros recentes** (erros, avisos ou tudo, 7 dias) e a pasta dos logs. Rotas `GET /api/health` e `GET /api/logs`, só em `localhost`.

## Testes de falha
| Falha | Comportamento esperado | Teste |
|---|---|---|
| Sem internet | Prospecção tenta de novo e explica; painel de saúde avisa que CRM e backups continuam | `src/lib/prospecting/osm-retry.test.ts`, `src/lib/health/checks.test.ts` |
| Overpass fora (429/504) | Novas tentativas com espera, depois mensagem clara | `src/lib/prospecting/osm-retry.test.ts` |
| Claude Code, Codex ou navegador ausentes | Status "indisponível" com o que instalar, sem erro; painel aponta cada um | `src/lib/reliability/failure-matrix.test.ts` |
| App fechado no meio de uma geração | O job volta pausado, sem resultado pela metade, e o painel conta como interrompido | `src/lib/reliability/failure-matrix.test.ts` |
| Disco cheio no backup | "Sem espaço em disco… Nada foi alterado", sem pasta pela metade, evento no log; o próximo backup funciona | `src/lib/reliability/failure-matrix.test.ts` |
| Armazenamento do navegador cheio | Gravação recusada sem perder o CRM | `src/lib/data/store.local.test.ts` |
| Pasta sem permissão / disco cheio | Painel de saúde mostra o problema e o que fazer | `src/lib/health/checks.test.ts` |
| Sessão expirada (Supabase) | Faixa pede novo login; nada é descartado em silêncio | `src/lib/data/store.remote.test.ts` |

## Modo Supabase (dados reais)
Com `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` em `.env.local`, o painel exige login em `/entrar` (e-mail e senha) e grava no Postgres com RLS. Cada operação atualiza a tela na hora e envia ao servidor só o que mudou, numa transação (função `apply_changes`), depois de validar com Zod. Um aviso "Salvando…" aparece durante a gravação. Se ela falhar, uma faixa oferece **Tentar novamente** ou **Descartar**: nada se perde em silêncio. Dados de demonstração nunca vão ao banco. Em Configurações › Sistema há **Importar dados locais (JSON)**, que aceita só exports com dados reais e pede confirmação.

Configuração (uma vez):
1. Crie o projeto no Supabase e copie a URL e a chave anon/publishable para `.env.local` (modelo em `.env.example`). **Nunca** use a `service_role` no app.
2. Rode as migrations de `supabase/migrations/` em ordem no SQL Editor do painel (`20261107120000_initial_schema.sql`, `20261109120000_lead_source_prospeccao_ia.sql` `20261110120000_sellora2_stages_status_scope.sql`, `20261111174117_lead_demos_approval.sql`, `20261111220000_finance_production.sql` e `20261203120000_project_sites.sql`). A terceira só amplia listas aceitas e acrescenta a coluna de escopo; sem ela o banco recusa os status e etapas novos. A última (Financeiro) é aditiva: forma de pagamento, categoria, observações, cancelamento de contrato e um gatilho que impede pagamentos acima do valor do lançamento; o cabeçalho do arquivo traz o SQL para reverter. A de sites vendidos (2A) também é aditiva e reversível. Faça backup (Configurações › Exportar) antes de aplicar. Alternativa: `npx supabase link` + `npx supabase db push`.
3. Em Authentication › Providers › Email, desligue **Allow new users to sign up**. Crie os usuários em Authentication › Users.
4. Opcional: o teste de RLS com dois usuários de teste é `node --env-file=.env.local scripts/rls-check.mjs` (variáveis no cabeçalho do script).

## Prospecção IA (aba em Leads)
Encontra estabelecimentos por cidade/UF, segmento, raio (5/10/20/50 km), quantidade (10/20/50/100) e tipo de oportunidade (sem site, site desatualizado, só redes sociais, todas). Implementa no servidor o fluxo da skill `local-client-prospector` (`.claude/skills/local-client-prospector/`): **pesquisa → verificação de presença digital → classificação** HOT/WARM/LOW/SKIP com score 0–100 justificado (critérios no `SKILL.md` e em `src/lib/prospecting/classify.ts`).

- **Executor real, sem custo:** OpenStreetMap (lista oficial do IBGE para localizar a cidade, com Nominatim só como reserva; Overpass para os estabelecimentos) + conferência HTTP de cada site encontrado (HTTPS, meta viewport, ano do rodapé, link de telefone/WhatsApp, domínio gratuito, site fora do ar). Sem chave, sem API paga, sem IA generativa. Dados © colaboradores do OpenStreetMap (ODbL).
- **Cidades:** o campo só aceita municípios oficiais do IBGE da UF escolhida (5.571 municípios em 27 UFs, `src/lib/prospecting/municipios.json`, gerado por `scripts/build-municipios.mjs`). A coordenada da sede vem dessa lista, então a etapa "localizar a cidade" não depende de busca por nome. Cidade na UF errada mostra a UF certa e um botão para trocar; o servidor repete a validação.
- **Servidores sobrecarregados:** a busca de estabelecimentos alterna entre servidores Overpass públicos (até 6 tentativas com espera crescente, dentro do limite da pesquisa) antes de informar falha.
- **Ativar:** `PROSPECCAO_EXECUTOR=osm` em `.env.local` e reiniciar o servidor. Sem isso a aba mostra "Integração não configurada" e nada é executado ou simulado.
- **Usar:** Leads → aba **Prospecção IA** → preencher o formulário → **Buscar os 10 melhores leads**. O progresso aparece em "Execução" (fase, candidatos, analisados, avisos, **Cancelar**). Resultados na tabela (busca, filtros por temperatura/segmento/situação, ordenação, paginação, seleção múltipla, exportação CSV/JSON) e no painel lateral (diagnóstico, problemas, score, evidências verificado/declarado/não verificado, fontes, sugestão de pacote).
- **Importar e gerar:** "Gerar prospecção com demo" na lista ou no menu do resultado; o painel de diagnóstico permite adicionar apenas ao CRM. Duplicidade por nome+cidade, telefone, site e Instagram é conferida sem sobrescrever o cadastro existente. O lead entra em Novo, origem Prospecção IA, prioridade pela classe e diagnóstico nas observações.
- **Modo Supabase:** rode também `supabase/migrations/20261109120000_lead_source_prospeccao_ia.sql` (amplia a origem aceita). Sem ela a gravação do lead importado é recusada pelo banco e a faixa de erro oferece tentar de novo/descartar.
- **Limites:** 1 pesquisa ativa por usuário, 2 no servidor, 10 por hora, 5 min por pesquisa, até 150 sites conferidos por pesquisa, Nominatim a 1 req/s. Rotas `/api/prospeccao/*` exigem login no modo Supabase e só atendem `localhost` no modo demonstração.
- **Onde ficam os dados:** histórico de pesquisas e resultados no `localStorage` deste navegador (por conta); jobs no servidor só em memória por 1 h. Leads importados vão para o CRM (localStorage ou Postgres, conforme o modo).
- **Limitações honestas:** a cobertura do OpenStreetMap varia (cidades menores trazem poucos resultados); "sem site" significa que a fonte não registra site — a ausência não é confirmada por busca na web (marcada como **não verificada**); Instagram não é aberto (exige login); layout, velocidade e conteúdo do site não são avaliados visualmente (use a skill `website-audit`). Nenhuma mensagem é enviada.

## Demos e mensagens para aprovação

Em **Leads → Prospecção IA**, **Buscar os 10 melhores leads** pesquisa a região e apresenta até dez oportunidades HOT/WARM, ordenadas por pontuação comercial, confiança e proximidade. A busca salva os resultados para revisão. O administrador confere o diagnóstico e usa **Gerar prospecção com demo** para importar os selecionados ao CRM e iniciar a geração de demos e mensagens. Sem seleção, o botão usa os resultados visíveis da lista atual. Pesquisas anteriores ficam separadas por região no histórico. Ganhos e perdidos ficam de fora da geração, e demos existentes são reaproveitadas.

A aba **Leads → Demos** (`/leads?aba=demos`) mostra um cartão por negócio, com miniatura, nome, cidade, status e trecho da mensagem. A Prospecção IA mostra o progresso e um acesso à aba Demos. Abra o cartão para ver **a demo de um lado e a mensagem do outro** (empilhadas no celular), com alternância de prévia Computador/Celular. Revise, salve alterações, confirme a conferência e aprove. Filtros: Para aprovar, Aprovadas, Envios e Todas; busca por nome, cidade e telefone.

**Recusar demo** (botão vermelho no cartão, com confirmação) muda só o estado daquela demo para recusada: ela sai das demais filas, perde a aprovação e não pode ser aprovada, editada, copiada, aberta no WhatsApp nem marcada como enviada até ser restaurada. Lead, mensagem, envio declarado e histórico ficam; uma nota no CRM registra quem recusou e quando. Em **Recusadas**, abra o cartão para ver a demo, o histórico e **Restaurar para aguardando aprovação** (exige nova aprovação). Reimportar o mesmo estabelecimento não desfaz a recusa.

Depois de aprovar, **Abrir no WhatsApp** usa o recurso oficial [clique para conversa](https://faq.whatsapp.com/5913398998672934) para abrir o destinatário com texto e link preenchidos. Sem API paga, automação de navegador ou disparo; você precisa apertar Enviar no WhatsApp. Telefones brasileiros recebem DDI 55 se ausente; outros países exigem +DDI explícito. Telefone ausente/inválido desabilita a abertura. O Sellora não verifica se o número tem WhatsApp. Use com destinatários que autorizaram o contato. A opção de copiar a mensagem continua disponível.

**Já enviei → Confirmar envio manual** é uma declaração do operador, não confirmação de entrega. Só essa ação atualiza o último contato, registra atividade WhatsApp e move Novo/Qualificado para Contatado; demais etapas são preservadas. Abrir o WhatsApp não grava contato. A mesma versão para o mesmo número não gera registros repetidos. O histórico guarda a última mensagem declarada (texto, destinatário, data e revisor); alterações posteriores preservam esse registro. O indicador diário conta leads distintos com envio declarado no fuso America/Sao_Paulo, com referência de 10 contatos/dia, sem agendamento ou garantia de entrega.

A aprovação guarda data e identificação da conta/perfil atual, sem papel separado de aprovador. Editar e salvar o texto revoga a aprovação. Os modelos de referência usam a versão 3, com composição definida pelo nome, cidade, UF e segmento do negócio. Cinco layouts combinam paletas, tipografia, título, enquadramento da imagem e ordem das seções. A composição é salva junto à demo e incorporada ao link, mantendo a aparência ao recarregar ou abrir em outro navegador. Os cartões mostram a mesma direção visual da prévia.

**v3: uma demo diferente por estabelecimento, sem IA.** O tipo do negócio sai do nome ("Barbearia", "Spa", "Cabeleireira", "Pizzaria"…) ou, sem pista no nome, da categoria do OpenStreetMap guardada na demo; por fim, do segmento. São 26 tipos em [src/lib/demos/kinds.ts](src/lib/demos/kinds.ts) (barbearia, salão, estética/spa, massagem, unhas, tatuagem, restaurante, café/padaria, lanchonete, bar, clínica, odontologia, veterinária, terapias, academia, oficina, pet shop, escritório, escola, reparos, moda, casa, eletrônicos…), cada um com títulos, textos, seções, tipografia, foto adequada (ou nenhuma) e três paletas. Um hash do nome + cidade escolhe paleta, título e layout (foto ao lado, foto em destaque ou tipográfico com monograma), então dois salões da mesma cidade saem diferentes, e a mesma empresa sempre recebe a mesma demo. Tipos sem fotografia licenciada adequada usam o layout tipográfico em vez de uma foto de outro ramo. A mensagem cita o tipo ("o site da barbearia de vocês"). Para ajustar textos ou paletas, edite `kinds.ts`; os testes em `kinds.test.ts` conferem a detecção e a variação. Nenhuma mensagem é enviada pelo Sellora.

> Merge 2026-11-12: a v3 "por tipo de negócio" veio do ramo paralelo. Demos v3 **sem** `design` continuam abrindo com esse visual (`DemoSiteV3`); demos novas seguem o fluxo acima (v3 personalizada, v4 conceito aprovado, v5 gerada).

**Demo Generator V6 (padrão desde 2026-11-12; reestruturado em 2026-11-13).** Cada demo nova é um site próprio de **uma ou duas páginas** (`index.html` e, quando melhora a experiência, uma segunda página como `servicos.html`), com `styles.css`, `script.js` (quando há interação) e `assets/`. Ao clicar em **Gerar demo**, o app executa sozinho 11 etapas: validação do cadastro; análise comercial, direção de arte justificada, verificação de originalidade e planejamento (com até duas revisões, revalidadas a cada vez); produção (o **Claude** escreve textos, design e código enquanto o **Codex** gera só as imagens, até três, a partir das especificações fotográficas do Claude; pessoas fictícias podem aparecer como ilustração, nunca apresentadas como equipe ou clientes reais); validação estrutural; QA em navegador real (Edge/Chrome, 1440/1024/768/390/360 px em cada página, com toque no menu do celular, Tab, página sem JavaScript e movimento reduzido); até duas rodadas de correção direcionada com revalidação e preservação da melhor versão (defeitos de leitura como texto sobreposto, título cortado, rolagem horizontal e conteúdo invisível são **bloqueantes**: nunca aparecem como aprovados); **revisão de impacto visual** (o Claude avalia as capturas reais em seis critérios ponderados, meta 8/10, e abaixo da meta faz até duas rodadas de correção direcionada, cada uma com novo QA técnico e reavaliação; sem capturas ou sem avaliador, fica `visual_review_unavailable`, sem nota inventada); entrega com capturas, `qa.json`, `visual-review.json` e `diagnostics.json`. As regras vêm da skill `.agents/skills/demo-generator-v6` (núcleo, direção de arte, perfis por segmento, implementação e revisão; cada etapa recebe só a sua) e nenhuma skill interativa é chamada. Problemas críticos impedem a entrega (falha recuperável: **Tentar novamente** retoma das etapas salvas, sem refazer briefing nem imagem, até três tentativas). Corrigíveis não resolvidos, originalidade pendente ou imagem substituída por composição SVG deixam a demo **pendente de revisão**, nunca com sucesso genérico. Em **Leads → Demos → Revisar**, a opção **Prévia | Código** mostra os arquivos reais, o relatório de QA por gravidade (corrigíveis, avisos, originalidade, revisão humana) e **Baixar código ZIP** (os mesmos bytes servidos na prévia). Os arquivos ficam em `<dados>/sites/<id>` (`%APPDATA%/sellora/demo-generator/sites` no Windows) e nunca são regravados. Demos antigas continuam funcionando. O site é servido com CSP `sandbox` (sem acesso ao Sellora, sem rede, sem formulários). Limites por demo: até 3 imagens geradas (`SELLORA_DEMO_MAX_IMAGES`, 1 a 3), 2 revisões de briefing, 2 rodadas de correção e 6 chamadas ao Claude por tentativa, mais até 5 chamadas da revisão visual (`SELLORA_DEMO_VISUAL_REVIEW_ROUNDS`, 0 a 3 rodadas, padrão 2; consumo registrado à parte em `diagnostics.json`).

**Cloud 3D (`/dashboard/cloud-3d`).** Escritório 3D do Claw3D (MIT) mostrando os agentes reais da Sellora, hoje o Gerador de Demos, com status, etapa atual, histórico, falhas e links para a demo e o lead no painel lateral. Somente observação. A ponte é o Sellora Agent Bridge (`/api/agents/*`, SSE) e o adaptador em `integrations/claw3d/`. Para ver o escritório no desenvolvimento: `node integrations/claw3d/setup.mjs` (uma vez) e `node integrations/claw3d/launcher.mjs` com a Sellora rodando na porta 3100. Sem o escritório no ar, a aba mostra o painel e o motivo. Detalhes e limitações em `docs/CLAW3D_INTEGRATION.md`.

**Gerador integrado com Unique Site Designer (v5).** O Sellora lê a skill em `.agents/skills/unique-site-designer/` a cada geração e usa `codex app-server` com a conta ChatGPT conectada ao Codex local. O próprio app produz direção, textos e uma imagem ilustrativa inédita, sem aprovação separada da imagem. Funciona apenas no computador local com Codex instalado e geração de imagens disponível; consome limites ou créditos do plano, sem alternativa automática por API paga. Use **Gerar demo exclusiva com IA** no lead ou a ação da Prospecção IA. A fila é sequencial e pausa pendências ao reabrir; uma ação do administrador retoma os leads escolhidos.

**Imagens só pelo Codex (desde 2026-11-12).** A integração paga com o Google Gemini (Nano Banana) e a skill de terceiros `imagen` foram removidas a pedido do usuário: nenhuma API paga de imagem é chamada. As imagens das demos vêm do Codex da conta ChatGPT conectada no computador; quando ele não está disponível ou a cota acaba, a V6 usa composições gráficas SVG gratuitas e registra o motivo. Demos antigas que citem "Gemini" continuam abrindo (o campo é aceito só para leitura).

**Claude escreve, Codex só desenha.** No V6, textos, direção de arte e código são sempre do Claude (Sonnet 5.5; esforço alto na criação e médio nas revisões); o Codex só gera imagens. O Sellora chama o Claude Code local (`claude -p`, sem ferramentas, sem MCP, sem sessão salva); `ANTHROPIC_API_KEY` e variáveis de API do ambiente são removidas da chamada para não cobrar por API. **Conta Claude dedicada às demos:** defina `SELLORA_DEMO_CLAUDE_CONFIG_DIR` (no `.env.local` ou no `sellora.env` do app Windows) com uma pasta absoluta só para as demos e faça o login uma vez nela: `$env:CLAUDE_CONFIG_DIR="<pasta>"; claude auth login --claudeai` (a variável vale só para aquela janela do PowerShell). O processo das demos recebe `CLAUDE_CONFIG_DIR` apenas no próprio ambiente; a conta principal e as variáveis do sistema não mudam. Sem login nessa pasta, o quadro do gerador mostra o procedimento e a geração não começa — nunca usa a conta principal no lugar. Sem a variável, o gerador usa o perfil padrão do Claude Code e diz isso no quadro. O executável é procurado em `SELLORA_CLAUDE_PATH`, no PATH, em `~/.local/bin` e na cópia que acompanha o app Claude para Windows; `SELLORA_CLAUDE_MODEL` troca o modelo. O seletor de texto Claude/Codex saiu do quadro: ele só valia para a v5, que a interface não aciona mais (demos v5 antigas continuam abrindo).

O gerador compara imagem por SHA-256, textos normalizados e composição com as demos acessíveis e criações anteriores salvas. Colisões persistentes e falhas de conta/cota ficam explícitas, preservando a demo anterior. Mensagens editadas e histórico de envio são conservados; edições concorrentes impedem sobrescrita. A revisão humana confere fatos, qualidade e similaridade visual ou semântica além dessas verificações.

Os conceitos aprovados de Cravo e Canela e Headmasters em São Paulo/SP permanecem no catálogo v4. **Aplicar conceito aprovado** atualiza esses negócios preservando mensagem editada e envio anterior. Os leitores v1–v4 continuam compatíveis. Histórico e licenças em `docs/DEMO_DESIGN_HISTORY.md` e `public/demos/unique/ASSETS.md`.

Para atualizar demos v1/v2 já cadastradas, use **Leads → Demos → Personalizar demos antigas** ou **Personalizar visual da demo** na revisão individual. A atualização conserva o snapshot comercial, a mensagem e o histórico de contatos e exige nova aprovação. Links antigos continuam renderizando sua versão original. A geração por pesquisa continua reaproveitando demos existentes, que podem ser atualizadas por essas ações.

Composições React/CSS para restaurantes, beleza, saúde, serviços, comércio e outros, com fotografias de referência locais licenciadas (fontes em [public/demos/ASSETS.md](public/demos/ASSETS.md)). A personalização visual usa os dados do cadastro e combina variações predefinidas. Conteúdo e fotografia de referência por segmento podem se repetir. As prévias usam nome, segmento, cidade/UF e telefone disponível, com **Demonstração não oficial**. Fotografias são identificadas como ilustrativas. Serviços, preços, avaliações e credenciais exigem confirmação. A demo guarda um snapshot do cadastro. Alterações posteriores no lead preservam a prévia revisada.

O link `/demo#…` contém só esse snapshot comercial validado, sem notas, e-mail ou score. Abre em outro navegador sem depender do localStorage do autor. Na v5, a imagem fica no servidor de origem: outro navegador precisa acessar essa mesma instalação. O backup JSON do CRM não inclui esses arquivos; preserve o diretório de dados do gerador (`%APPDATA%/sellora/demo-generator` no Windows; `.sellora-data/` no desenvolvimento). O fragmento não é um segredo, não é autenticado e não é revogável. O renderizador é público, não indexável e não consulta o CRM; as demais rotas continuam protegidas no modo Supabase. **Localhost/IP privado serve para testes na máquina/rede**. Para envio externo, hospede o Sellora em um endereço público e abra esse endereço para copiar o link. Nenhum deploy foi feito nesta implementação.

No modo local, demos/aprovações acompanham o lead no localStorage e no JSON exportado. No modo Supabase, aplique antes `supabase/migrations/20261111174117_lead_demos_approval.sql` (JSONB nullable em `leads.demo`, herda o RLS). Todas as migrations foram executadas em Postgres local via PGlite, com gravação/leitura e limites JSONB verificados; não houve acesso, aplicação ou validação em projeto remoto nesta sessão. Histórico de pesquisas permanece neste navegador. Pesquisas ativas retomam ao reabrir a aba; o preparo ocorre quando o navegador recebe o resultado concluído. Não há agendador nem worker independente do navegador.

Validação em 2026-11-11: testes unitários de geração/idempotência, qualificação, aprovação/edição, mapeamento/validação, conclusão de pesquisas e isolamento da rota pública; navegador isolado com geração manual, aprovação/cópia/edição, recarga e fluxo de pesquisa com resposta controlada; prévia independente em outro contexto, layouts 320/375/768/1024/1440 px. Consulta real Campinas/SP, beleza, 5 km, até 10 resultados: concluída com 10 oportunidades após uma falha inicial HTTP 502 do Overpass. Nenhuma mensagem enviada.

### Publicação das demos (Coolify)

Demos V6 podem ser publicadas na ficha do lead (**Publicação da demo**): os arquivos vão para um repositório GitHub só de demos e o Coolify hospeda cada lead em seu próprio subdomínio. O estado vem do Coolify, e a demo só é marcada como **Publicado** depois que a página servida confere com o arquivo gerado. Há publicação, republicação, nova tentativa, verificação, cópia do link e histórico. Nada é enviado ao lead. Desligada até configurar as variáveis de `docs/COOLIFY_INTEGRATION.md`; ainda não testada contra um Coolify real.

### Preparar a abordagem automaticamente (opcional)

Em **Leads → Geração de Demos**, selecione os leads e use **Gerar e preparar envio**. O fluxo reaproveita geração, correções e revisão visual do V6; depois confere QA e originalidade, publica no Coolify configurado e libera a mensagem com o link confirmado desta versão. A revisão fica atribuída à automação, sem registrar aprovação humana, contato ou envio. Confira a prévia e use **Copiar mensagem com demo** ou **Abrir no WhatsApp** para enviar manualmente.

**Pedidos de ajuste.** Em **Leads → Demos → Revisar → Pedir ajustes**, cada pedido fica pendente na demo (além da nota no histórico do CRM) e pode ser removido antes de gerar. Ao clicar em **Gerar nova versão com o ajuste pedido**, o gerador V6 recebe os pedidos e um resumo da versão anterior (título, hero, fontes, paleta e seções, sem dados do lead) e os aplica como prioridade no planejamento e no código. As correções técnicas e visuais não podem desfazê-los, e a revisão visual confere nas capturas se cada pedido foi atendido. Com ajustes, as versões anteriores do mesmo negócio saem da comparação de originalidade. Concluída a geração, os pedidos aparecem como aplicados naquela versão. Registrar um pedido não inicia a IA.

**Publicação manual (sem Coolify).** Na ficha do lead, em **Publicação da demo → Publicação manual**: baixe o ZIP, publique-o num host estático (ex.: app.netlify.com/drop, com conta gratuita para o site não expirar), cole o link `https://` e clique em **Registrar link publicado**. A mensagem copiada e o WhatsApp passam a usar esse link. Links locais (127.0.0.1, localhost, rede interna) são recusados; uma nova versão da demo invalida o link anterior; uma publicação do Coolify nunca é substituída. A preparação automática de envio continua exigindo o Coolify.

**Abordagem comercial (primeiro contato sem link).** Na ficha do lead e na revisão da demo, o painel **Abordagem** monta rascunhos editáveis, sem IA e sem envio automático, pensados para conseguir uma resposta: **Primeiro contato** (curto, sem link, com nome, cidade e segmento, termina com pergunta), **Lead interessado** (leva o link da demo aprovada com o aviso de conceito não oficial e imagens ilustrativas), **Lead indeciso** e **Lead recusou** (sem insistir). Nunca afirma que o negócio não tem site; problemas do site só aparecem quando a Prospecção IA os verificou por HTTP. Cada rascunho varia por lead e é comparado com os primeiros contatos já registrados; **Outra versão** troca o texto. **Já enviei** registra a atividade de WhatsApp e, no primeiro contato, move Novo/Qualificado para Contatado. A mensagem com a demo, no painel da demo, fica para depois do interesse. Regras e testes em `src/lib/outreach/`.

O método manual continua disponível em **Adicionar à fila**, com aprovação e publicação manuais. Para automatizar desde a pesquisa, marque a geração automática e a opção adicional de revisar/publicar/preparar mensagem na Prospecção. Pesquisas antigas não ativam esse fluxo.

Sem Coolify, com falha na publicação, QA pendente, imagem substituta, revisão visual indisponível ou mensagem editada, a demo permanece salva e a pendência aparece na fila. **Tentar preparar envio** reutiliza a demo e não gera outra. Os dois avisos informativos de categoria/telefone ausente são mantidos no relatório; a ausência de telefone aparece antes de abrir o WhatsApp. Mantenha o Sellora aberto; após reabrir, use **Retomar**. Pausa/cancelamento afetam somente a preparação escolhida e preservam a demo; publicação já iniciada no Coolify pode terminar e não é desfeita.

## Testes de ponta a ponta (E2E)
`npm run test:e2e` abre o app de verdade no Edge instalado (Playwright com `channel: "msedge"`; nenhum navegador é baixado) e percorre os fluxos essenciais em 1280×900, com Home e cadastro de lead repetidos em 390×844 (`@celular`):

| Fluxo | O que confere | Arquivo |
|---|---|---|
| Home em demonstração | Rótulo de dados fictícios, indicadores, fila do dia, sem rolagem lateral; barra lateral leva a Leads e Financeiro | `e2e/home.spec.ts` |
| Criar lead | Campos obrigatórios recusados com foco no primeiro erro; cadastro abre a ficha, aparece na busca e continua depois de recarregar | `e2e/leads.spec.ts` |
| Mover no pipeline | Menu "Mover para…" do cartão no Kanban troca a coluna e a etapa persiste | `e2e/leads.spec.ts` |
| Financeiro › Rentabilidade | Período, base e agrupamento mudam a tabela; o nome do projeto abre o financeiro do projeto | `e2e/finance.spec.ts` |
| Backup manual | Backup gravado na pasta isolada com manifesto; CRM baixado é JSON com os mesmos leads; servidor fora no meio do pedido mostra "Nada foi alterado" e o botão volta a funcionar | `e2e/backups.spec.ts` |
| Bloqueio do app | Liga com PIN, bloqueia pelo menu, PIN errado, app reaberto começa bloqueado, bloqueio por inatividade, desligar exige PIN | `e2e/app-lock.spec.ts` |
| Acessibilidade | axe-core (WCAG 2.0, 2.1 e 2.2 A/AA e boas práticas) nas 10 telas, em computador e celular, e com formulário com erros, ficha do lead, filtros, avisos, menu do usuário e tela de bloqueio abertos; foco volta ao botão ao fechar | `e2e/a11y.spec.ts` |

Como funciona: o Playwright sobe um `next dev` próprio em `127.0.0.1:3195` com `SELLORA_DATA_DIR` e `SELLORA_BACKUP_DIR` numa pasta temporária criada a cada execução e apagada no fim (`SELLORA_E2E_KEEP=1` mantém). Supabase e chave da nuvem ficam vazios à força, então os testes nunca tocam dados reais nem serviço pago; o CRM do modo local vive no navegador, e cada teste começa com a base de demonstração de um perfil novo. Qualquer `console.error` ou erro não tratado na página reprova o teste. Feche um `npm run dev` aberto nesta pasta antes (o Next não deixa dois `next dev` na mesma pasta). Sem Edge (macOS), use `SELLORA_E2E_CHANNEL=chrome npm run test:e2e`. Relatório em `playwright-report/` e rastros das falhas em `test-results/e2e/` (ambos ignorados pelo Git).

`npm run test:e2e:prod` roda os mesmos testes contra o build de produção (`next build` + `next start`, o servidor que o app empacotado usa), com as mesmas variáveis vazias também no build; leva uns 2 minutos a mais e regrava a pasta `.next`.

O axe acha só parte dos problemas de acessibilidade: navegação por teclado e leitor de tela de verdade continuam sendo conferidos à mão.

## Qualidade e segurança
Aplicação autenticada; dados reais somente no backend; RLS; validação de formulários; sem chaves no Git; sem scraping agressivo; sem envios em massa ou cobranças automáticas. Publicação automática exige a opção de preparação e Coolify configurado. E2E nos fluxos essenciais, lint, typecheck e build antes da entrega.

## Modernização de sites locais

A skill [`modernizar-sites-locais`](.claude/skills/modernizar-sites-locais/SKILL.md) está disponível no projeto para analisar o site de um negócio e preparar uma prévia navegável com diagnóstico, fontes, pendências e cartão antes/depois em computador e celular.

Peça ao agente `Use modernizar-sites-locais para analisar e modernizar https://site-do-negocio.com.br`, usando a URL real do negócio. Os guias e scripts de captura e comparação estão na pasta da skill. O capturador requer Playwright ou Playwright Core e Chromium compatível disponíveis no ambiente. O guia também orienta a montagem do cartão com imagens obtidas por outro navegador.

## Arquivos para Claude Code
- `CLAUDE.md`: regras permanentes do agente.
- `docs/PRODUCT_CONTEXT.md`: visão, usuários, escopo e prioridades.
- `docs/DASHBOARD_SPEC.md`: especificação funcional e visual do dashboard.
- `docs/ROADMAP.md`: milestones e critérios de aceite.
- `docs/DESIGN_SYSTEM.md`: direção visual do dashboard.
- `docs/FRONTEND_PLAYBOOK.md`: princípios de UI/UX, formulários, estados, motion, scroll, acessibilidade e performance.
- `docs/CLIENT_WEBSITES.md`: produção de sites de clientes (direção criativa, storytelling, segmentos, pré-publicação, referências).
- `docs/WORKFLOW.md`: integração de novas instruções, padrão de prompts, quality gate e formato de relatório.
- `docs/SKILLS_SETUP.md`: skills locais e externas, com status verificado.
- `docs/DECISIONS.md`: registro de decisões.
- `docs/AI_HANDOFF.md`: **estado atual da Sellora 2.0**, o que foi testado, pendências e próximos passos (ler primeiro ao retomar em outra sessão ou conta).
- `.claude/skills/*/SKILL.md`: habilidades reutilizáveis do projeto.

O procedimento para incorporar novas instruções está em `docs/WORKFLOW.md` §3.

## Rodar localmente
Requisitos verificados: Node 24.15 e npm 11.12 (Windows); Node 24.22 e npm 11.19 (macOS 13.4, só modo desenvolvimento). `npm run doctor` confere Node, dependências, Claude Code, Codex, navegador do QA, `.env.local` e pastas de dados, e diz como resolver o que faltar. Nenhuma variável de ambiente é necessária no modo demonstração. As variáveis do Supabase são lidas no build e no `dev`: reinicie o servidor depois de alterá-las.

```bash
npm ci
npm run doctor     # diagnóstico do ambiente
npm run dev        # http://localhost:3000
npm run lint
npm run typecheck
npm run test       # Vitest: métricas, schemas, repositório, fluxo de venda, CSV, diff/mapeadores, validação do servidor, fila do modo Supabase, prospecção
npm run build
```

## Estrutura
```
src/app/                 rotas (7 páginas) + layout + tokens (globals.css)
src/components/shell/    AppShell, sidebar BranchedMenu, busca global, notificações, menu do usuário
src/components/ui/       card, botão, campos, select, modal/sheet, popover, menu, tabela, estados, toast
src/components/charts/   linha neon, barras, empilhadas, segmentada, heatmap, donut, radar (SVG)
src/components/<módulo>/ formulários e detalhes de leads, clientes, projetos, propostas, financeiro
src/components/views/    composição de cada página
src/lib/data/            semente demo, store (local | Supabase), repositório, diff, mapeadores, validação e server actions
src/lib/supabase/        configuração e cliente de servidor
src/lib/auth/            login/logout (server actions)
src/proxy.ts             proteção de rotas e renovação de sessão
supabase/migrations/     esquema, FKs, índices, RLS e função apply_changes
scripts/rls-check.mjs    teste de RLS contra o projeto real (dois usuários)
src/lib/prospecting/     Prospecção IA: catálogo, classificação/score, OpenStreetMap, conferência HTTP segura, jobs, ponte para o CRM
src/app/api/prospeccao/  rotas status, jobs (POST) e jobs/[id] (GET/DELETE)
src/components/prospecting/ aba Prospecção IA (formulário, execução, tabela, painel)
src/lib/metrics/         regras de cálculo (testadas)
src/lib/schemas.ts       validação Zod
```

## Repositório
https://github.com/LuisCrivellaro/Sellora
