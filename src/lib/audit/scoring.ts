import { auditCategories, type AuditCategory, type AuditCheck, type AuditPass, type AuditReport, type CheckStatus } from "./types";

/**
 * Regras da auditoria: medição → item com status, valor legível, recomendação e frase comercial.
 * Limites de velocidade seguem os do Core Web Vitals (LCP 2,5/4 s, CLS 0,1/0,25, TTFB 0,8/1,8 s).
 * Item sem medição fica `unknown` e não entra na nota.
 */

const seconds = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
const megabytes = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.round(b / 1024)} KB`);
const band = (value: number, good: number, poor: number): CheckStatus => (value <= good ? "pass" : value <= poor ? "warn" : "fail");

type Http = AuditReport["http"];

interface Builder {
  add(c: Omit<AuditCheck, "recommendation" | "pitch" | "weight"> & { recommendation?: string | null; pitch?: string | null; weight?: number }): void;
}

export function buildChecks(http: Http, desktop: AuditPass | null, mobile: AuditPass | null, now = new Date()): AuditCheck[] {
  const checks: AuditCheck[] = [];
  const b: Builder = {
    add: (c) => checks.push({ weight: 1, ...c, recommendation: c.status === "pass" || c.status === "unknown" ? null : c.recommendation ?? null, pitch: c.status === "pass" || c.status === "unknown" ? null : c.pitch ?? null }),
  };
  const page = mobile ?? desktop;
  const unknown = (id: string, category: AuditCategory, label: string, why = "não medido") => b.add({ id, category, label, status: "unknown", value: why });

  /* ── Velocidade no celular (4G e CPU simulados) ── */
  if (mobile?.timing.lcpMs != null) {
    const v = mobile.timing.lcpMs;
    b.add({ id: "lcp", category: "performance", label: "Conteúdo principal aparece (LCP)", status: band(v, 2500, 4000), value: seconds(v), weight: 3,
      recommendation: "Reduzir o peso da imagem principal, adiar scripts que não são da primeira tela e usar cache.",
      pitch: `No celular, o conteúdo principal do site leva ${seconds(v)} para aparecer (medido em 4G simulado; o recomendado é até 2,5 s).` });
  } else unknown("lcp", "performance", "Conteúdo principal aparece (LCP)");
  if (mobile?.timing.cls != null) {
    const v = mobile.timing.cls;
    b.add({ id: "cls", category: "performance", label: "Estabilidade do layout (CLS)", status: band(v, 0.1, 0.25), value: v.toFixed(2).replace(".", ","), weight: 2,
      recommendation: "Reservar espaço para imagens, banners e fontes para o conteúdo não pular durante o carregamento.",
      pitch: "O conteúdo muda de lugar enquanto a página carrega, o que faz o visitante tocar no lugar errado." });
  } else unknown("cls", "performance", "Estabilidade do layout (CLS)");
  if (mobile?.timing.ttfbMs != null) {
    const v = mobile.timing.ttfbMs;
    b.add({ id: "ttfb", category: "performance", label: "Resposta do servidor (TTFB)", status: band(v, 800, 1800), value: seconds(v),
      recommendation: "Ativar cache no servidor ou trocar por hospedagem mais rápida.", pitch: `O servidor demora ${seconds(v)} para começar a responder.` });
  } else unknown("ttfb", "performance", "Resposta do servidor (TTFB)");
  if (mobile && mobile.network.requests > 0) {
    const v = mobile.network.bytes;
    b.add({ id: "weight", category: "performance", label: "Peso total da página", status: band(v, 2 * 1024 * 1024, 4 * 1024 * 1024), value: `${megabytes(v)} em ${mobile.network.requests} arquivos`, weight: 2,
      recommendation: mobile.network.imageBytes > v / 2 ? "Comprimir e redimensionar as imagens (são a maior parte do peso)." : "Remover scripts e arquivos não usados.",
      pitch: `A página inicial baixa ${megabytes(v)} no celular${mobile.network.imageBytes > v / 2 ? ", a maior parte em imagens sem otimização" : ""}.` });
  } else unknown("weight", "performance", "Peso total da página");

  /* ── Celular e responsividade ── */
  if (page) {
    const meta = page.dom.viewportMeta;
    b.add({ id: "viewport", category: "mobile", label: "Configurado para celular (viewport)", status: meta && /width\s*=\s*device-width|initial-scale\s*=\s*1(\.0)?\b/i.test(meta) ? "pass" : "fail", value: meta ?? "ausente", weight: 3,
      recommendation: "Adicionar <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> e revisar o layout no celular.",
      pitch: "O site não está configurado para celular: no telefone ele aparece como a versão de computador, miniaturizada." });
  } else unknown("viewport", "mobile", "Configurado para celular (viewport)");
  if (mobile) {
    b.add({ id: "overflow", category: "mobile", label: "Sem rolagem lateral no celular", status: mobile.dom.overflowPx > 2 ? "fail" : "pass", value: mobile.dom.overflowPx > 2 ? `${mobile.dom.overflowPx}px para fora da tela` : "ok", weight: 2,
      recommendation: "Corrigir elementos mais largos que a tela (imagens, tabelas, larguras fixas).", pitch: "No celular, parte do conteúdo fica para fora da tela e a página rola para o lado." });
    b.add({ id: "small-text", category: "mobile", label: "Texto legível no celular", status: mobile.dom.smallText === 0 ? "pass" : mobile.dom.smallText <= 10 ? "warn" : "fail", value: mobile.dom.smallText ? `${mobile.dom.smallText} trechos com menos de 12px` : "ok",
      recommendation: "Usar pelo menos 16px no texto corrido e 12px em legendas.", pitch: "Parte dos textos fica pequena demais para ler no celular." });
    b.add({ id: "taps", category: "mobile", label: "Botões e links fáceis de tocar", status: mobile.dom.smallTaps <= 2 ? "pass" : mobile.dom.smallTaps <= 8 ? "warn" : "fail", value: mobile.dom.smallTaps ? `${mobile.dom.smallTaps} alvos com menos de 40px` : "ok",
      recommendation: "Aumentar a área de toque de links e botões para pelo menos 40–48px.", pitch: "Links e botões pequenos dificultam o toque no celular." });
  } else for (const [id, label] of [["overflow", "Sem rolagem lateral no celular"], ["small-text", "Texto legível no celular"], ["taps", "Botões e links fáceis de tocar"]]) unknown(id, "mobile", label);

  /* ── SEO básico ── */
  if (page) {
    const t = page.dom.title?.trim() ?? "";
    b.add({ id: "title", category: "seo", label: "Título da página", status: !t ? "fail" : t.length < 10 || t.length > 70 ? "warn" : "pass", value: t ? `"${t.slice(0, 80)}" (${t.length} caracteres)` : "ausente", weight: 2,
      recommendation: "Título com nome do negócio, serviço principal e cidade, entre 30 e 65 caracteres.", pitch: t ? null : "A página não tem título: no Google e na aba do navegador aparece só o endereço." });
    const d = page.dom.metaDescription?.trim() ?? "";
    b.add({ id: "description", category: "seo", label: "Descrição para o Google", status: !d ? "fail" : d.length < 50 || d.length > 170 ? "warn" : "pass", value: d ? `${d.length} caracteres` : "ausente",
      recommendation: "Escrever uma meta description de 120–160 caracteres com serviço, cidade e chamada para contato.", pitch: d ? null : "O site não tem descrição para o Google, que escolhe um trecho qualquer da página." });
    const h1 = page.dom.h1.length;
    b.add({ id: "h1", category: "seo", label: "Título principal (h1)", status: h1 === 1 ? "pass" : h1 === 0 ? "fail" : "warn", value: h1 ? `${h1}: "${page.dom.h1[0].slice(0, 60)}"` : "nenhum",
      recommendation: h1 === 0 ? "Ter um h1 dizendo o que o negócio faz e onde." : "Manter um único h1 por página." });
    b.add({ id: "lang", category: "seo", label: "Idioma declarado", status: page.dom.lang ? "pass" : "warn", value: page.dom.lang ?? "ausente", weight: 0.5, recommendation: "Declarar <html lang=\"pt-BR\">." });
    if (page.dom.images > 0) {
      const missing = page.dom.imagesWithoutAlt;
      b.add({ id: "alt", category: "seo", label: "Imagens com texto alternativo", status: missing === 0 ? "pass" : missing / page.dom.images <= 0.3 ? "warn" : "fail", value: `${page.dom.images - missing} de ${page.dom.images}`,
        recommendation: "Descrever as imagens no atributo alt (acessibilidade e busca por imagens)." });
    }
    b.add({ id: "noindex", category: "seo", label: "Liberado para o Google", status: page.dom.noindex ? "fail" : "pass", value: page.dom.noindex ? "marcado como noindex" : "ok", weight: 3,
      recommendation: "Remover o noindex: hoje a página pede para não aparecer no Google.", pitch: "A página está marcada para não aparecer no Google (noindex)." });
    const local = page.dom.jsonLdTypes.some((type) => /LocalBusiness|Organization|Restaurant|Store|Dentist|Physician|Salon|Shop|Service/i.test(type));
    b.add({ id: "schema", category: "seo", label: "Dados estruturados do negócio", status: local ? "pass" : "warn", value: page.dom.jsonLdTypes.length ? page.dom.jsonLdTypes.slice(0, 4).join(", ") : "nenhum", weight: 0.5,
      recommendation: "Adicionar JSON-LD LocalBusiness com nome, endereço, telefone e horário." });
    b.add({ id: "og", category: "seo", label: "Prévia ao compartilhar (Open Graph)", status: page.dom.ogTitle ? "pass" : "warn", value: page.dom.ogTitle ? "ok" : "ausente", weight: 0.5,
      recommendation: "Adicionar og:title, og:description e og:image para o link aparecer bem no WhatsApp." });
  } else for (const [id, label] of [["title", "Título da página"], ["description", "Descrição para o Google"], ["h1", "Título principal (h1)"]]) unknown(id, "seo", label);
  if (http.sitemap !== null) b.add({ id: "sitemap", category: "seo", label: "Sitemap", status: http.sitemap ? "pass" : "warn", value: http.sitemap ? "encontrado" : "não encontrado em /sitemap.xml", weight: 0.5, recommendation: "Publicar /sitemap.xml e enviá-lo ao Google Search Console." });

  /* ── Contato e conversão ── */
  if (page) {
    const direct = page.dom.telLinks + page.dom.whatsappLinks;
    b.add({ id: "contact-link", category: "contact", label: "Telefone ou WhatsApp clicável", status: page.dom.whatsappLinks > 0 ? "pass" : page.dom.telLinks > 0 ? "warn" : "fail",
      value: direct ? `${page.dom.whatsappLinks} WhatsApp, ${page.dom.telLinks} telefone` : "nenhum link de contato direto", weight: 3,
      recommendation: page.dom.telLinks ? "Adicionar botão de WhatsApp com mensagem pronta." : "Adicionar botão de WhatsApp e telefone clicável (tel:).",
      pitch: direct ? "O site não tem botão de WhatsApp: quem quer falar precisa copiar o número." : "No site não há como tocar para ligar ou chamar no WhatsApp." });
    if (mobile) b.add({ id: "cta-fold", category: "contact", label: "Chamada para ação na primeira tela (celular)", status: mobile.dom.ctaAboveFold.length ? "pass" : "fail",
      value: mobile.dom.ctaAboveFold.length ? mobile.dom.ctaAboveFold.slice(0, 3).map((t) => `"${t}"`).join(", ") : "nenhuma", weight: 2,
      recommendation: "Colocar uma ação clara (Agendar, Pedir orçamento, Chamar no WhatsApp) visível sem rolar.",
      pitch: "Ao abrir o site no celular, não aparece nenhuma ação como agendar, pedir orçamento ou chamar no WhatsApp." });
    b.add({ id: "location", category: "contact", label: "Como chegar (mapa)", status: page.dom.mapsLinks > 0 ? "pass" : "warn", value: page.dom.mapsLinks ? "link de mapa encontrado" : "sem link de mapa",
      recommendation: "Adicionar endereço com link para o Google Maps." });
    b.add({ id: "form-email", category: "contact", label: "Formulário ou e-mail", status: page.dom.forms + page.dom.mailtoLinks > 0 ? "pass" : "warn", value: `${page.dom.forms} formulário(s), ${page.dom.mailtoLinks} e-mail`, weight: 0.5,
      recommendation: "Oferecer um formulário curto ou e-mail para quem prefere não ligar." });
  } else unknown("contact-link", "contact", "Telefone ou WhatsApp clicável");

  /* ── Técnico e confiança ── */
  if (http.reachable || http.error) {
    b.add({ id: "online", category: "technical", label: "Site no ar", status: http.reachable ? "pass" : "fail", value: http.reachable ? `HTTP ${http.status ?? "ok"}` : http.error ?? "fora do ar", weight: 3,
      recommendation: "Recolocar o site no ar e monitorar a disponibilidade.", pitch: `O site estava fora do ar quando verificamos (${http.error ?? "sem resposta"}).` });
  }
  if (http.reachable) {
    b.add({ id: "https", category: "technical", label: "Conexão segura (HTTPS)", status: http.https ? "pass" : "fail", value: http.https ? "sim" : "não", weight: 3,
      recommendation: "Instalar certificado HTTPS (gratuito com Let's Encrypt) e redirecionar o HTTP.", pitch: "O navegador mostra \"Não seguro\" ao abrir o site, porque ele não usa HTTPS." });
    if (http.https && http.redirectsToHttps !== null) b.add({ id: "https-redirect", category: "technical", label: "HTTP redireciona para HTTPS", status: http.redirectsToHttps ? "pass" : "warn", value: http.redirectsToHttps ? "sim" : "não", weight: 0.5,
      recommendation: "Redirecionar http:// para https:// em todas as páginas." });
  }
  if (http.freeHost) b.add({ id: "domain", category: "technical", label: "Domínio próprio", status: "warn", value: http.freeHost,
    recommendation: "Usar domínio próprio (.com.br) em vez de subdomínio gratuito.", pitch: `O site está num endereço gratuito (${http.freeHost}), sem domínio próprio.` });
  if (page) {
    b.add({ id: "broken-images", category: "technical", label: "Imagens carregando", status: page.dom.brokenImages === 0 ? "pass" : "fail", value: page.dom.brokenImages ? `${page.dom.brokenImages} quebrada(s)` : "ok",
      recommendation: "Corrigir ou remover as imagens quebradas.", pitch: `Há ${page.dom.brokenImages} imagem(ns) quebrada(s) na página inicial.` });
    b.add({ id: "js-errors", category: "technical", label: "Sem erros de JavaScript", status: page.jsErrors.length === 0 ? "pass" : "warn", value: page.jsErrors.length ? `${page.jsErrors.length} erro(s)` : "ok", weight: 0.5,
      recommendation: "Corrigir os erros do console, que podem quebrar menus e formulários." });
    if (page.network.mixedContent > 0) b.add({ id: "mixed", category: "technical", label: "Sem conteúdo inseguro misturado", status: "warn", value: `${page.network.mixedContent} arquivo(s) por http://`, recommendation: "Carregar todos os arquivos por https://." });
    const year = page.dom.copyrightYear;
    if (year) {
      const age = now.getFullYear() - year;
      b.add({ id: "updated", category: "technical", label: "Site atualizado", status: age <= 1 ? "pass" : age <= 3 ? "warn" : "fail", value: `© ${year}`,
        recommendation: "Atualizar conteúdo, fotos e o ano do rodapé.", pitch: age >= 3 ? `O rodapé do site ainda mostra © ${year}, o que passa a impressão de site abandonado.` : null });
    }
    b.add({ id: "favicon", category: "technical", label: "Ícone na aba (favicon)", status: page.dom.favicon ? "pass" : "warn", value: page.dom.favicon ? "sim" : "não", weight: 0.5, recommendation: "Adicionar favicon com a marca." });
    if (page.dom.loremIpsum) b.add({ id: "lorem", category: "technical", label: "Sem texto de modelo", status: "fail", value: "\"lorem ipsum\" encontrado", weight: 2,
      recommendation: "Substituir o texto de modelo por conteúdo real.", pitch: "O site ainda tem texto de modelo (\"lorem ipsum\") no lugar do conteúdo." });
  }
  return checks;
}

const STATUS_VALUE: Record<CheckStatus, number | null> = { pass: 1, warn: 0.5, fail: 0, unknown: null };

/** Nota 0–100 por categoria (média ponderada dos itens medidos) e geral (média das categorias com nota). */
export function scoreChecks(checks: AuditCheck[]): { scores: Record<AuditCategory, number | null>; overall: number | null } {
  const scores = {} as Record<AuditCategory, number | null>;
  for (const category of auditCategories) {
    let sum = 0, weight = 0;
    for (const c of checks) {
      const v = STATUS_VALUE[c.status];
      if (c.category !== category || v === null) continue;
      sum += v * c.weight;
      weight += c.weight;
    }
    scores[category] = weight ? Math.round((sum / weight) * 100) : null;
  }
  const measured = Object.values(scores).filter((v): v is number => v !== null);
  return { scores, overall: measured.length ? Math.round(measured.reduce((s, v) => s + v, 0) / measured.length) : null };
}

/** Limitações sempre explícitas no relatório. */
export function limitationsFor(http: Http, browser: AuditReport["browser"], mobile: AuditPass | null): string[] {
  const out = ["Medição de laboratório: uma execução, celular com 4G e CPU 4× mais lenta simulados. Visitantes reais podem ter tempos diferentes."];
  out.push("Aparência e qualidade do conteúdo não recebem nota automática: avalie pelas capturas.");
  out.push("Só a página inicial foi auditada.");
  if (!browser.executed) out.push(`O navegador não rodou (${browser.reason ?? "motivo desconhecido"}): só as checagens HTTP valem neste relatório.`);
  if (http.blocked) out.push("O site recusou o acesso automatizado (HTTP 401/403/429); os resultados podem não refletir o que um visitante vê.");
  if (mobile && mobile.network.blockedPrivate > 0) out.push(`${mobile.network.blockedPrivate} pedido(s) da página para endereços internos foram bloqueados por segurança.`);
  if (mobile && mobile.timing.lcpMs === null) out.push("O navegador não informou o LCP desta página (pode acontecer em páginas sem imagem ou texto grande).");
  return out;
}
