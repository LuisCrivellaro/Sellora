import { segmentMeta } from "../constants";
import type { Client, Database, PortfolioEntry, Project, ProjectSite } from "../types";

/**
 * Portfólio da Sellora (Fase 2B). Um site só entra com autorização do cliente
 * registrada (data e como foi obtida), no ar e com endereço público. Sem
 * autorização para o nome, aparece só segmento e cidade. A exportação é um
 * único index.html estático, pronto para hospedagem gratuita; o app não publica nada.
 */

export const DEFAULT_PORTFOLIO: PortfolioEntry = { consent: "nao_pedido", decidedOn: null, evidence: "", showName: true, summary: "" };

/** Sites cadastrados antes da 2B não têm o campo: valem como "não pedido". */
export const portfolioOf = (site: Pick<ProjectSite, "portfolio"> | null | undefined): PortfolioEntry => site?.portfolio ?? DEFAULT_PORTFOLIO;

export type PortfolioBlocker = "sem_site" | "recusado" | "sem_autorizacao" | "fora_do_ar" | "sem_endereco";

export const portfolioBlockerLabel: Record<PortfolioBlocker, string> = {
  sem_site: "Site no ar não cadastrado",
  recusado: "Cliente não autorizou",
  sem_autorizacao: "Falta a autorização do cliente",
  fora_do_ar: "Site não está no ar",
  sem_endereco: "Sem endereço público",
};

export function portfolioBlockers(project: Pick<Project, "site" | "publishedUrl">): PortfolioBlocker[] {
  const site = project.site;
  if (!site) return ["sem_site"];
  const out: PortfolioBlocker[] = [];
  const { consent } = portfolioOf(site);
  if (consent === "recusado") out.push("recusado");
  else if (consent !== "autorizado") out.push("sem_autorizacao");
  if (site.status !== "publicado") out.push("fora_do_ar");
  if (!project.publishedUrl) out.push("sem_endereco");
  return out;
}

export interface PortfolioItem {
  projectId: string;
  leadId: string | null;
  /** Nome do cliente, ou "Segmento em Cidade" quando o nome não foi autorizado. */
  name: string;
  segment: string;
  place: string;
  url: string;
  host: string;
  summary: string;
  year: number | null;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
};

function itemOf(project: Project, client: Client | undefined): PortfolioItem {
  const entry = portfolioOf(project.site);
  const segment = client ? segmentMeta[client.segment].label : "";
  const place = client ? [client.city, client.uf].filter(Boolean).join("/") : "";
  const anonymous = [segment || "Site", client?.city ? `em ${client.city}` : ""].filter(Boolean).join(" ");
  const when = project.deliveredAt ?? project.publishedAt;
  return {
    projectId: project.id,
    leadId: client?.leadId ?? null,
    name: entry.showName && client ? client.name : anonymous,
    segment,
    place,
    url: project.publishedUrl,
    host: hostOf(project.publishedUrl),
    summary: entry.summary,
    year: when ? new Date(when).getFullYear() : null,
  };
}

/** Sites prontos para o portfólio, do mais recente ao mais antigo. */
export function portfolioItems(db: Pick<Database, "projects" | "clients">): PortfolioItem[] {
  const clients = new Map(db.clients.map((c) => [c.id, c]));
  return db.projects
    .filter((p) => portfolioBlockers(p).length === 0)
    .sort((a, b) => (b.deliveredAt ?? b.publishedAt ?? "").localeCompare(a.deliveredAt ?? a.publishedAt ?? ""))
    .map((p) => itemOf(p, clients.get(p.clientId)));
}

/* ───────────── Exportação estática ───────────── */

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const IMAGE_RE = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const safeUrl = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
};

export interface PortfolioExport {
  title: string;
  intro: string;
  contact: string;
  items: (PortfolioItem & { image: string | null })[];
  /** Base de demonstração: faixa "Demonstração" e noindex. */
  demo: boolean;
  generatedAt: Date;
}

const STYLES = `:root{--bg:#f5f2ec;--ink:#1c1b18;--soft:#5f5b52;--line:#e3ddd1;--card:#fffdf8;--accent:#1d5b4a;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#131311;--ink:#f0ede5;--soft:#aaa597;--line:#2d2c28;--card:#1b1a17;--accent:#86d3b8;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:1120px;margin:0 auto;padding:clamp(40px,7vw,80px) 20px 64px}
header{max-width:680px;margin-bottom:clamp(32px,5vw,48px)}
h1{font-size:clamp(2rem,5vw,3.25rem);line-height:1.05;letter-spacing:-.02em;margin:0 0 16px;text-wrap:balance}
.intro{color:var(--soft);font-size:1.08rem;margin:0;white-space:pre-line}
.contact{margin:16px 0 0;font-weight:600}
.grid{list-style:none;margin:0;padding:0;display:grid;gap:24px;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;overflow:hidden;display:flex;flex-direction:column}
.shot{aspect-ratio:16/10;background:var(--line);margin:0}
.shot img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.shot.none{display:grid;place-items:center;color:var(--soft);font-size:.9rem}
.body{padding:18px 20px 20px;display:flex;flex-direction:column;gap:6px;flex:1}
h2{font-size:1.15rem;line-height:1.3;margin:0}
.meta{color:var(--soft);font-size:.9rem;margin:0}
.summary{margin:4px 0 0}
a{color:var(--accent)}
.visit{margin-top:auto;padding-top:10px;font-weight:600;text-decoration:none;align-self:flex-start}
.visit:hover{text-decoration:underline}
a:focus-visible{outline:2px solid var(--accent);outline-offset:3px;border-radius:4px}
.empty{color:var(--soft)}
.demo{margin:0;background:#8a3b12;color:#fff;text-align:center;padding:10px 16px;font-weight:600}
footer{margin-top:56px;color:var(--soft);font-size:.85rem}`;

function card(item: PortfolioExport["items"][number]): string {
  const name = escapeHtml(item.name);
  const image = item.image && IMAGE_RE.test(item.image) ? item.image : null;
  const shot = image
    ? `<figure class="shot"><img src="${image}" alt="Página inicial do site ${name}" width="1280" height="800" loading="lazy" decoding="async"></figure>`
    : `<div class="shot none" aria-hidden="true">${escapeHtml(item.host)}</div>`;
  const meta = [item.segment, item.place, item.year ? String(item.year) : ""].filter(Boolean).map(escapeHtml).join(" · ");
  const url = safeUrl(item.url);
  return `<li class="card">${shot}<div class="body"><h2>${name}</h2>${meta ? `<p class="meta">${meta}</p>` : ""}${item.summary ? `<p class="summary">${escapeHtml(item.summary)}</p>` : ""}${
    url ? `<a class="visit" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.host)} <span aria-hidden="true">↗</span></a>` : ""
  }</div></li>`;
}

/** Página única (HTML + CSS embutido + capturas embutidas). Todo texto vindo do CRM é escapado. */
export function buildPortfolioHtml(input: PortfolioExport): string {
  const title = escapeHtml(input.title.trim() || "Portfólio");
  const intro = input.intro.trim();
  const description = escapeHtml((intro || input.title).replace(/\s+/g, " ").slice(0, 155));
  const day = input.generatedAt.toLocaleDateString("pt-BR");
  const list = input.items.length ? `<ul class="grid">${input.items.map(card).join("")}</ul>` : `<p class="empty">Nenhum site no portfólio ainda.</p>`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
${input.demo ? `<meta name="robots" content="noindex, nofollow">\n` : ""}<style>${STYLES}</style>
</head>
<body>
${input.demo ? `<p class="demo" role="note">Demonstração: dados fictícios. Não publique este arquivo.</p>\n` : ""}<main>
<header><h1>${title}</h1>${intro ? `<p class="intro">${escapeHtml(intro)}</p>` : ""}${input.contact.trim() ? `<p class="contact">${escapeHtml(input.contact.trim())}</p>` : ""}</header>
${list}
<footer>Sites publicados com autorização de cada cliente. Atualizado em ${day}.</footer>
</main>
</body>
</html>
`;
}
