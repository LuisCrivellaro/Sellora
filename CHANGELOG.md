# Histórico de atualizações do Sellora

## Próxima atualização

- Demos V7 a partir de templates (Leads › Modelos): 5 sites completos de hamburgueria (Smash Street, Gourmet Premium, American Retro, Artesanal, Modern Minimal) com prévias de desktop, celular e página inteira. Você aprova, recusa ou desativa cada um; só os aprovados entram na escolha automática, e a aprovação vale para a versão avaliada. "Gerar com este template" monta a demo com nome, cidade, contato e Instagram do lead, textos do template (sem IA) ou uma chamada de texto com IA, imagens do Codex até o limite (padrão 3) e fotos licenciadas do template no resto. A demo passa pelo mesmo QA do V6 e sai para revisão; o painel da demo mostra o template usado. O V6 continua sendo o padrão.
- Avisos pelo sistema operacional (opcional, desligado por padrão, em Configurações › Follow-ups e avisos): com o Sellora aberto, mesmo minimizado, itens urgentes novos do sino viram notificação do sistema. Ao ligar, o que já estava no sino não é avisado; cada fato avisa uma vez, no máximo 3 por vez e com intervalo de 10 minutos; respeita o silenciar. No app desktop a permissão de notificação vale só para a janela principal, nunca para as demos nem para o escritório 3D.
- Antes e depois: quando um item numérico (LCP, CLS, peso) muda de faixa por uma diferença menor que a margem de uma medição de laboratório (0,3 s, 0,03, 50 KB ou 10%), ele não conta como melhora nem piora e não vira fato para a abordagem; o motivo aparece na comparação.
- Auditoria: "Ver como chegar" e "Traçar rota" contam como chamada para ação na primeira tela do celular (é a ação principal de muitos negócios locais).

## 1.9 — 2026-12-04

- Windows: o Sellora passa a ser instalado (instalador só para o usuário, sem pedir administrador) em vez de rodar como `.exe` portátil. O app instalado abre em cerca de 5 s; o portátil se descompactava a cada abertura e levava de 28 s a 2 min. Perfil, `sellora.env`, backups e dados continuam em `%APPDATA%\sellora` e não são apagados ao desinstalar. A atualização instala a nova versão por cima e troca os atalhos antigos "Sellora X.Y" pelo atalho "Sellora".

## 1.8 — 2026-12-04

- Dados protegidos: se o CRM salvo no aparelho não puder ser lido (arquivo corrompido, versão diferente ou armazenamento bloqueado), o app não grava mais a demonstração por cima. Guarda uma cópia do conteúdo original, abre vazio, pausa a gravação e oferece restaurar um backup, baixar os dados originais ou começar uma base nova.
- Backups em Configurações: automático (6 h, diário, semanal ou desligado), manual e de segurança antes de restaurar, restaurar a demonstração ou começar do zero. Cada backup leva o CRM, o histórico do navegador e os arquivos das demos, com SHA-256 por arquivo, verificação de integridade e restauração confirmada que nunca sobrescreve arquivos de demos existentes.
- Tokens do `sellora.env` (Coolify, GitHub) passam a ser cifrados no próprio arquivo com a proteção do sistema (DPAPI no Windows, Keychain no macOS).
- Claude Code do app Claude encontrado também no macOS; Codex e navegador do QA procurados nas instalações comuns. Novo `npm run doctor` mostra o que falta no computador e como resolver.
- Auditoria de site na ficha do lead: Chrome/Edge real mede velocidade no celular (4G e CPU simulados: LCP, CLS, TTFB, peso), responsividade, SEO básico, contato e conversão e problemas técnicos, com nota por categoria, recomendações, capturas de computador e celular e "fatos verificados para a abordagem" prontos para copiar. Aparência não recebe nota automática; limitações sempre explícitas. Pedidos da página para a rede interna são bloqueados.
- Antes e depois: na ficha do lead e na revisão da demo, a demo V6 é medida pelo mesmo motor da auditoria e comparada com o site atual (notas nos itens medidos igual, categorias, capturas lado a lado, itens que mudaram e fatos medidos para copiar). O que depende da hospedagem ou do noindex da demo fica fora da comparação, com o motivo; a demo é sempre rotulada como conceito. A auditoria da ficha se atualiza sozinha quando a comparação mede o site atual.
- Fila do dia na Home: os leads em aberto em ordem de prioridade, cada um com os pontos explicados (score da Prospecção IA, nota da auditoria do site, etapa, dias sem contato, demo pronta ou aprovada, próxima ação vencida) e o próximo passo sugerido. Ao lado, os leads parados há 14 dias ou mais e a conversão por segmento, que só mostra a taxa com 5 ou mais leads decididos e sempre informa o tamanho da amostra.
- Avisos de follow-up no sino: próxima ação vencida, follow-ups e tarefas com prazo, cadência por etapa com limite de toques, proposta sem resposta, projeto atrasado e falha na geração de demo, cada um com link para o registro, "Adiar 1 dia" e "Dispensar" (só volta com fato novo). Regras em Configurações › Follow-ups e avisos: cadência por etapa, máximo de toques, intervalo mínimo, prazo da proposta, tipos de aviso, silenciar e desligar. Nenhuma mensagem é enviada automaticamente.
- Biblioteca de modelos em Leads › Modelos: os 8 arquétipos de primeira tela da V6 e as demos aprovadas, com prévia, segmento, etiquetas, busca e filtros. "Usar como base" leva só a estrutura (hero e sequência de seções) para a próxima geração; a identidade é criada de novo e a verificação de originalidade continua valendo.
- Provedores de IA em Configurações: o Claude Code local continua padrão; a API da Anthropic pode ser ligada como opção paga por uso, só com chave no servidor, teto mensal, teto por geração e confirmação de cada geração, com custo estimado e gasto real do mês à vista.
- Sites vendidos na ficha do projeto: domínio, provedor, endereço, status de publicação, renovação e custos (hospedagem, domínio e outros; mensais, anuais ou únicos). Os vencimentos viram despesas a pagar no financeiro com um clique, cada período uma vez só, e a renovação aparece no sino 30 dias antes.
- Portfólio em Projetos: registre a autorização de cada cliente (data, como foi obtida, nome opcional e texto), capture a página do site no ar e baixe um index.html pronto para hospedagem gratuita com os sites autorizados.
- Rentabilidade no Financeiro: receita, custos, lucro e margem realizados, previstos e estimados (com o saldo dos contratos e os custos de site ainda não lançados), por projeto, cliente e mês, em cinco períodos.
- Backups: escolha quantos automáticos manter, veja o espaço ocupado e livre no disco (com aviso), filtre por tipo, baixe o CRM de um backup e saiba quando há pastas de backup interrompidas.
- Registros técnicos locais (14 dias, sem segredos nem dados do CRM) para entender falhas de backup, auditoria, prospecção, publicação e Supabase.
- Saúde do sistema em Configurações: pastas, espaço em disco, backup atrasado, Claude Code, Codex, navegador, internet, gerações interrompidas e erros recentes, cada um com o que fazer, e os registros recentes na mesma tela.
- Testes de falha cobrindo disco cheio no backup, ferramentas locais ausentes e app fechado no meio de uma geração (os demais cenários já tinham teste).
- Testes de ponta a ponta no navegador (`npm run test:e2e`): Home, cadastro de lead, pipeline, rentabilidade e backup manual, no computador e no celular, com dados temporários que nunca tocam o CRM real.
- Bloqueio do app opcional em Configurações: PIN ao abrir e depois de um tempo sem uso, "Bloquear agora" no menu do usuário, espera crescente depois de 5 PINs errados. O PIN não é guardado (só um hash) e o bloqueio não cifra os dados, como a tela avisa.
- Aplicativo Windows mais fechado: nenhuma janela sai do app nem por redirecionamento, permissões além de copiar texto e tela cheia ficam negadas e o executável não aceita mais `NODE_OPTIONS`, `--inspect` nem ser usado como Node (`ELECTRON_RUN_AS_NODE`).
- Acessibilidade revista com axe-core em todas as telas, no computador e no celular: botões passam a ter como nome o texto que mostram (para quem usa comando de voz), o selo do sino ficou legível, o painel de avisos abre com foco nele em vez de abrir uma dica por cima, os menus não escondem mais o resto da página do leitor de tela, links pequenos ganharam área de toque e o link "Provedores" ficou sublinhado. Os testes de ponta a ponta passam a reprovar violações e rodam também contra o build de produção (`npm run test:e2e:prod`).
- Electron atualizado para 45.6.1 (correções de segurança do Chromium 156 e do V8).
- Dependências revisadas no `npm audit`: nenhuma vulnerabilidade conhecida nas dependências de produção (SDK da Anthropic 1.17.0) e correções em ferramentas de desenvolvimento (`cross-spawn`, `tar`, `typescript-eslint`).
- Escritório 3D roda em processos utilitários do Electron e não recebe mais os tokens do `sellora.env` nem chaves de IA ou do Supabase.
- Verificações do app empacotado esperam até 5 minutos pela abertura do portátil e mostram o tempo medido.

## 1.7 — 2026-11-16

- Abordagem comercial: novo painel na ficha do lead e na revisão da demo, com rascunhos editáveis sem IA. O primeiro contato é curto, personalizado, sem link e termina com pergunta. Há respostas para lead interessado (com a demo aprovada e o aviso de conceito não oficial com imagens ilustrativas), indeciso e que recusou. As mensagens nunca afirmam que o negócio não tem site, só citam problemas do site verificados pela Prospecção IA e variam entre leads, inclusive do mesmo segmento. "Já enviei" registra o contato no CRM e conta na meta diária.
- Pedidos de ajuste da demo passam a orientar a próxima geração: o gerador recebe os pedidos e o resumo da versão anterior, e a revisão visual confere cada um. Os pedidos ficam pendentes até a geração, podem ser removidos e depois aparecem como aplicados.
- Publicação manual da demo (ZIP + host estático + link registrado) sem depender do Coolify.
- WhatsApp: a Prospecção prefere o celular ou WhatsApp do estabelecimento, e a ficha avisa quando o número é fixo.

## 1.6 — 2026-11-14

- Preparação automática opcional: gerar demo V6, conferir QA técnico/visual e originalidade, publicar no Coolify configurado e preparar mensagem com o link confirmado. O envio continua manual.
- Mantidos os controles e padrões manuais. A Prospecção oferece opção separada para encaminhar os qualificados ao fluxo completo, sem ativar pesquisas antigas.
- Pendências de QA, imagens substitutas, revisão visual ausente e mensagens editadas impedem a liberação automática. Os avisos informativos de categoria ou telefone ausente continuam visíveis.
- Retomar a preparação reutiliza a demo salva e a publicação existente. Pausa e cancelamento preservam outras demos e não desfazem publicações já iniciadas no Coolify.
- Revisão automática identificada no histórico, sem registrar contato ou envio. Testes de integração, edição concorrente, publicação, cancelamento, regressão manual e interface em perfil desktop isolado.

## 1.5 — 2026-11-14

- Escritório com quatro personagens: Agente de Prospecção, Agente Gerador de Demos, Publicação e Revisor de Demos. Papéis e atalhos separados nas áreas da Sellora.
- Revisor acompanha as etapas reais do QA V6 e mostra as pendências do relatório, sem duplicar geração, chamadas de IA ou aprovação humana.
- Nomes padrão antigos do 3D atualizados com preservação dos campos, avatares e nomes personalizados; alterações locais recebem backup.
- Testes ampliados para quatro personagens, troca de chat, perfis, atalhos, estados de QA e cartões independentes no Kanban.

## 1.4 — 2026-11-14

- Corrigida a preparação da sessão de chat do Claw3D: sincronizar opções de conversa não altera modelos, permissões ou tarefas reais da Sellora.
- New session limpa apenas a conversa local e sua deduplicação. Histórico de trabalho, leads, demos e tarefas em execução permanecem preservados.
- Consultas de agentes ociosos reaparecem ao recarregar o escritório, sem simular execução de tarefas.
- Acrescentado teste na interface real do Claw3D com bridge e perfil isolados, cobrindo primeiro envio, resposta, nova sessão e recuperação após recarregar.

## 1.3 — 2026-11-14

- Separadas as áreas Prospecção e Geração de Demos, com controles e progresso independentes; o acompanhamento da pesquisa continua ao navegar pelo aplicativo.
- Leads do CRM ou resultados selecionados podem entrar na fila de demos sem iniciar IA. A automação é opcional por pesquisa, deduplicada e preserva demos existentes.
- Integração entre módulos centralizada sem mudar banco, autenticação ou identificadores históricos; falha do gerador não invalida a pesquisa.
- Acrescentados testes de concorrência, cancelamento entre módulos, retomada de etapas salvas, deduplicação e regressão, além de verificação de interface no desktop e celular em perfis isolados.

- Chat do escritório responde status, histórico, ajuda e onde revisar, usando os registros reais da Sellora e sem chamadas de IA.
- Mensagens livres recebem orientação sobre os comandos disponíveis; o chat não inicia, cancela ou publica tarefas. Consultas indicam quando o bridge está desconectado.
- Histórico de consultas em memória, limitado e com deduplicação de envios; reiniciar o aplicativo limpa essas conversas sem alterar o histórico de execuções.

## 1.2 — 2026-11-14

- Cloud 3D agora mostra o status real dos agentes e permite abrir as demos para testar em computador ou celular e aprovar usando os controles existentes.
- Pedidos de ajuste ficam registrados no histórico do CRM e removem a aprovação anterior, preservando o site. A correção automática não é iniciada.
- Verificação do desktop ampliada para testar a abertura da entrega no escritório, a prévia móvel e o registro do ajuste em perfil isolado.

## 1.1 — 2026-11-14

- Corrigido o alcance dos controles na ficha individual. Pausar, retomar e cancelar afetam o estabelecimento exibido. A tela do lote mantém os controles globais.
- A geração individual mantém as demais demos pausadas e cada pedido usa o identificador do lead escolhido. Cliques repetidos são deduplicados.
- Adicionado cancelamento seguro após a etapa atual, com preservação das demos já existentes.
- Mantida a retomada das etapas salvas.
- Centralizada a versão em `version.json`, com sequência de dois componentes e avanço de 1.9 para 2.0.
- Adicionado o comando de atualização validada, com proteção contra incrementos repetidos, restauração da versão em caso de falha e atualização do atalho do Windows.
- Incluídos testes de isolamento entre gerações individuais, lote e controles, além da validação do desktop em perfil separado.
- Gerador V6 reestruturado: o Claude escreve textos, design e código e o Codex gera só as imagens, a partir de uma especificação fotográfica detalhada.
- Demos com uma ou duas páginas. A segunda página só entra quando melhora a experiência e passa pelas mesmas verificações, com links entre páginas conferidos.
- Direção de arte justificada antes do código, com perfis de apresentação por segmento e dois novos arquétipos de hero (faixa panorâmica e índice).
- Originalidade por identidade visual estruturada: hero, esqueleto de seções, tipografia, imagem, paleta e título. Trocar só a cor não diferencia mais, e a revisão do briefing é conferida de novo a cada rodada.
- QA mais rigoroso: cinco larguras por página (incluindo 360 px), sobreposição, títulos cortados, imagens distorcidas, menu do celular por toque, foco do teclado, página sem JavaScript, movimento reduzido, fontes carregadas, fatos não confirmados e botões sem ação.
- Problemas críticos impedem a entrega e permitem retomar das etapas salvas. Problemas não resolvidos, originalidade pendente ou imagem substituída deixam a demo pendente de revisão. O relatório separa corrigíveis, avisos, originalidade e revisão humana.
- Correções que trocam o título, as fontes, as seções ou as páginas são descartadas, e a melhor versão é mantida.
- Conta Claude separada para as demos (`SELLORA_DEMO_CLAUDE_CONFIG_DIR`), isolada da conta principal e sem troca silenciosa.
- Skills `demo-generator-v6` e `unique-site-designer` reorganizadas por etapa, com espelhos conferidos por teste.
- Demos V6 mais marcantes: direção de arte "sofisticada, expressiva e memorável", momento visual de assinatura obrigatório no planejamento, composições variadas por seção, tipografia com personalidade e movimento moderado por padrão (inclusive escritórios e clínicas), com revelação ao rolar, microinterações e respeito ao movimento reduzido.
- Até três imagens por demo (`SELLORA_DEMO_MAX_IMAGES=3`), cada uma com papel próprio, usada por uma seção e com cena diferente das outras. Fotografias ilustrativas podem ter pessoas fictícias, mãos em ação e ambientes em funcionamento, sempre identificadas como ilustrativas.
- Revisão de impacto visual: o Claude avalia capturas reais (desktop e celular) em seis critérios ponderados, com meta 8/10; abaixo da meta, até duas rodadas de correção direcionada, novo QA técnico e reavaliação. Nota, critérios, problemas e rodadas aparecem no relatório de QA, com custo registrado à parte.
- QA de sobreposição corrigido: perguntas recolhidas em `<details>` e links que quebram linha não contam mais como texto sobreposto (falso positivo que deixou a demo AJ Santos pendente em todas as larguras). As mensagens trazem trecho do texto e posição, a auditoria rola a página inteira antes de medir e conteúdo que continua invisível é detectado.
- Defeitos de leitura (texto sobreposto, título cortado, rolagem horizontal, conteúdo invisível, menu que não abre) são bloqueantes: vêm primeiro na correção e, se persistirem, a demo fica salva como pendente, com o defeito listado.
- O aviso de demonstração e de imagens ilustrativas não pode mais ser escondido pelo CSS da demo.
- Cloud 3D: perfis completos dos agentes Gerador de Demos, Prospecção e Coolify Deploy Agent no Agent Editor do Claw3D (Identity, Soul, Agents, User, Tools, Memory, Heartbeat). Perfis versionados em `integrations/claw3d/agent-profiles/`; edições feitas no escritório ficam no estado local do Claw3D, com cópia de segurança, e não alteram nenhum serviço. Nome, credenciais e agentes continuam sob controle da Sellora.
- Cloud 3D: agentes exibidos como Website Designer, Lead Generation Specialist e Deployment Manager (ids internos inalterados). Renomear pelo Agent Editor do Claw3D agora funciona e o nome persiste após recarregar e reiniciar o app.

## 1.0 — 2026-11-13

- Incluídas as alterações da branch Cloud 3D e do gerador V6.
- Adicionados pausa após a etapa atual, retomada e checkpoints locais.
- Reduzida a geração para uma imagem por demo.
- Criado o atalho Sellora 1.0 e validada a abertura do desktop com o escritório 3D.
