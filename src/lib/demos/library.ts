import { segmentMeta } from "../constants";
import type { Lead, Segment } from "../types";
import { normalizeText } from "../utils";
import type { DemoBase } from "./v6/base";
import { HERO_ARCHETYPES, SECTION_FUNCTIONS } from "./v6/schema";

/**
 * Biblioteca de modelos (Fase 1E): os arquétipos de hero da V6 e as demos V6 aprovadas, com busca e filtros.
 * Um modelo vira "base" do gerador: só a estrutura (hero e sequência de seções) segue para o briefing;
 * a identidade é sempre nova e as verificações de originalidade continuam valendo.
 */

export type HeroArchetype = (typeof HERO_ARCHETYPES)[number];
type SectionFunction = (typeof SECTION_FUNCTIONS)[number];

/** Descrições curtas (resumo de `.agents/skills/demo-generator-v6/references/direcao-de-arte.md`, seção 3). */
export const archetypeMeta: Record<HeroArchetype, { label: string; description: string; tags: string[] }> = {
  "foto-painel": { label: "Foto com painel", description: "Fotografia de ponta a ponta com painel ou faixa de texto por cima. Para quando a imagem mostra o lugar.", tags: ["fotografia", "imersivo", "ambiente"] },
  colunas: { label: "Colunas assimétricas", description: "Texto de um lado e imagem recortada do outro, em colunas de larguras diferentes.", tags: ["editorial", "equilibrado"] },
  tipografico: { label: "Tipográfico", description: "Nome ou título em escala muito grande ocupando a largura; imagem em faixa abaixo ou ao lado.", tags: ["tipografia", "marcante"] },
  moldura: { label: "Moldura", description: "Imagem dentro de uma forma deliberada (arco, retângulo alto, recorte) ao lado de texto editorial.", tags: ["editorial", "forma", "delicado"] },
  grade: { label: "Grade editorial", description: "Título, imagens de formatos diferentes e contato ocupando módulos da mesma grade.", tags: ["grade", "revista", "várias imagens"] },
  "cor-solida": { label: "Cor sólida", description: "Fundo de cor plana e forte com título e contato; a imagem entra logo depois.", tags: ["cor", "direto", "contato"] },
  "faixa-panoramica": { label: "Faixa panorâmica", description: "Título e ação no topo e uma faixa panorâmica de largura total fechando a primeira tela.", tags: ["panorâmico", "espaço", "fotografia"] },
  indice: { label: "Índice de serviços", description: "O que o negócio faz vira o elemento principal, como um índice tipográfico; imagem secundária. Bom para oficinas, clínicas e prestadores.", tags: ["serviços", "lista", "prestador"] },
};

const sectionLabel: Record<SectionFunction, string> = {
  hero: "abertura", apresentacao: "apresentação", oferta: "oferta", processo: "processo", espaco: "espaço", galeria: "galeria",
  diferenciais: "diferenciais", perguntas: "perguntas", localizacao: "localização", contato: "contato", chamada: "chamada", rodape: "rodapé",
};

export interface LibraryModel {
  key: string;
  kind: "arquetipo" | "demo";
  title: string;
  description: string;
  segment: Segment | null;
  tags: string[];
  hero: HeroArchetype;
  /** Imagem de prévia (captura 1440 da demo); arquétipos usam um esquema desenhado. */
  preview: string | null;
  /** Site da demo para abrir em nova aba. */
  siteUrl: string | null;
  approvedAt: string | null;
  base: DemoBase;
}

const isHero = (v: unknown): v is HeroArchetype => typeof v === "string" && (HERO_ARCHETYPES as readonly string[]).includes(v);
const isSection = (v: unknown): v is SectionFunction => typeof v === "string" && (SECTION_FUNCTIONS as readonly string[]).includes(v);

/** Arquétipo da demo: identidade estruturada ou o prefixo "[arquétipo]" do resumo (demos antigas). */
function demoHero(lead: Lead): HeroArchetype | null {
  const summary = lead.demo?.site?.summary;
  if (!summary) return null;
  if (isHero(summary.identity?.hero)) return summary.identity.hero;
  const match = summary.hero.match(/^\[([a-z-]+)\]/);
  return match && isHero(match[1]) ? match[1] : null;
}

export function libraryModels(leads: Lead[]): LibraryModel[] {
  const archetypes: LibraryModel[] = HERO_ARCHETYPES.map((hero) => ({
    key: `arquetipo:${hero}`,
    kind: "arquetipo",
    title: archetypeMeta[hero].label,
    description: archetypeMeta[hero].description,
    segment: null,
    tags: ["arquétipo V6", ...archetypeMeta[hero].tags],
    hero,
    preview: null,
    siteUrl: null,
    approvedAt: null,
    base: { kind: "arquetipo", id: hero, label: archetypeMeta[hero].label, hero, sections: [] },
  }));
  const demos: LibraryModel[] = [];
  for (const lead of leads) {
    const demo = lead.demo;
    const site = demo?.site;
    if (!demo || demo.status !== "approved" || demo.version !== 6 || !site) continue;
    const hero = demoHero(lead);
    if (!hero) continue;
    const identity = site.summary.identity;
    const sections = (identity?.sections ?? []).filter(isSection).slice(0, 12);
    const title = site.title || site.summary.headline || demo.business.name;
    demos.push({
      key: `demo:${site.id}`,
      kind: "demo",
      title,
      // O resumo guarda também uma assinatura técnica (hash de composição): só o título da página vai para a descrição.
      description: `${demo.business.name} · ${demo.business.city}/${demo.business.uf}. Título: “${site.summary.headline}”`.slice(0, 220),
      segment: demo.business.segment,
      tags: [
        archetypeMeta[hero].label.toLowerCase(),
        ...(identity ? [identity.tone === "escuro" ? "fundo escuro" : "fundo claro", identity.displayCategory ?? "", identity.pages === 2 ? "duas páginas" : ""] : []),
        ...sections.filter((s) => s !== "hero" && s !== "rodape").slice(0, 4).map((s) => sectionLabel[s]),
      ].filter(Boolean),
      hero,
      preview: site.preview ? `/api/demos/sites/${encodeURIComponent(site.id)}/preview` : null,
      siteUrl: `/sites/${encodeURIComponent(site.id)}/index.html`,
      approvedAt: demo.approvedAt ?? null,
      base: { kind: "demo", id: site.id, label: title.slice(0, 120), hero, sections },
    });
  }
  demos.sort((a, b) => (b.approvedAt ?? "").localeCompare(a.approvedAt ?? ""));
  return [...demos, ...archetypes];
}

export interface LibraryFilter {
  query?: string;
  kind?: "todos" | "arquetipo" | "demo";
  segment?: Segment | "todos";
  hero?: HeroArchetype | "todos";
}

export function filterModels(models: LibraryModel[], filter: LibraryFilter): LibraryModel[] {
  const terms = normalizeText(filter.query ?? "").split(/\s+/).filter(Boolean);
  return models.filter((m) => {
    if (filter.kind && filter.kind !== "todos" && m.kind !== filter.kind) return false;
    // Arquétipos servem a qualquer segmento: o filtro de segmento só restringe demos.
    if (filter.segment && filter.segment !== "todos" && m.kind === "demo" && m.segment !== filter.segment) return false;
    if (filter.hero && filter.hero !== "todos" && m.hero !== filter.hero) return false;
    if (!terms.length) return true;
    const haystack = normalizeText([m.title, m.description, m.tags.join(" "), m.segment ? segmentMeta[m.segment].label : "", archetypeMeta[m.hero].label].join(" "));
    return terms.every((t) => haystack.includes(t));
  });
}

export const findModel = (models: LibraryModel[], key: string | null) => (key ? models.find((m) => m.key === key) ?? null : null);
