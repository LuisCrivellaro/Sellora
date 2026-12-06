import { createHash } from "node:crypto";
import { detectDemoKind } from "../kinds";
import type { Segment } from "../../types";
import { automaticallyUsable, type TemplateManifest, type TemplateSegment } from "./manifest";
import type { ConfirmedFacts, V7Business } from "./content";

/**
 * Seleção determinística de template (sem IA, sem sorteio):
 *  1. filtra: segmento compatível, aprovado e licenciado (uma escolha explícita do administrador passa, com aviso), não bloqueado;
 *  2. pontua: palavras do nome/categoria, faixa de preço confirmada, nota de qualidade, uso recente e concorrência na mesma cidade;
 *  3. desempata por um hash estável (nome do negócio + id do template): o mesmo lead recebe sempre a mesma escolha
 *     e leads parecidos se espalham entre templates equivalentes.
 * O resultado traz a justificativa de cada candidato para o administrador conferir.
 */

export interface TemplateUse { templateId: string; segment: string; city: string; uf: string; at: string }
export interface SelectionPreferences {
  /** Escolha explícita do administrador: prevalece (com aviso se o template não estiver aprovado). */
  forced?: string | null;
  blocked?: string[];
  /** "Outra direção visual": exclui o template usado na versão anterior desta demo. */
  avoid?: string[];
}
export interface Candidate { id: string; name: string; score: number; reasons: string[]; excluded: string | null }
export interface Selection { chosen: TemplateManifest | null; ranked: Candidate[]; warnings: string[]; segments: TemplateSegment[] }

const norm = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const BURGER = /\bburger|\bhamburg|\bsmash|\bblend\b|\bx-?(salada|tudo|bacon)/;

/** Grupos da biblioteca que servem a este negócio (o mais específico primeiro; `multissegmento` sempre por último). */
export function templateSegmentsFor(business: V7Business): TemplateSegment[] {
  const text = norm(`${business.name} ${business.category ?? ""}`);
  const segment = (["restaurantes", "saude", "beleza", "servicos", "comercio", "outros"].includes(business.segment) ? business.segment : "outros") as Segment;
  const kind = detectDemoKind({ name: business.name, segment, category: business.category });
  const out: TemplateSegment[] = [];
  if (BURGER.test(text)) out.push("hamburgueria");
  const byKind: Partial<Record<string, TemplateSegment>> = {
    restaurante: "restaurante", bar: "restaurante", cafe: "cafeteria", barbearia: "barbearia", cabelo: "estetica", unhas: "estetica", estetica: "estetica", massagem: "estetica",
    clinica: "clinica", odonto: "clinica", terapia: "clinica", veterinaria: "clinica", academia: "academia", oficina: "automotivo", servico: "servicos", reparos: "servicos",
  };
  if (kind === "escritorio") out.push(/advoga|juridic|lawyer/.test(text) ? "advocacia" : /imobili|arquitet|corretor|estate|architect/.test(text) ? "imobiliaria" : "servicos");
  else if (kind === "lanchonete" && !out.includes("hamburgueria")) out.push("restaurante");
  else if (byKind[kind] && !out.includes(byKind[kind]!)) out.push(byKind[kind]!);
  out.push("multissegmento");
  return [...new Set(out)];
}

const stable = (value: string) => parseInt(createHash("sha256").update(value).digest("hex").slice(0, 8), 16) / 0xffffffff;

export function selectTemplate(templates: TemplateManifest[], business: V7Business, facts: ConfirmedFacts, history: TemplateUse[], prefs: SelectionPreferences = {}): Selection {
  const segments = templateSegmentsFor(business);
  const warnings: string[] = [];
  const text = norm(`${business.name} ${business.category ?? ""}`);
  const city = norm(`${business.city}|${business.uf}`);
  const recent = [...history].sort((a, b) => b.at.localeCompare(a.at));
  const blocked = new Set(prefs.blocked ?? []);
  const avoid = new Set(prefs.avoid ?? []);

  if (prefs.forced) {
    const forced = templates.find((template) => template.id === prefs.forced);
    if (forced) {
      if (!automaticallyUsable(forced)) warnings.push(`O template "${forced.name}" está com status "${forced.status}" (licença ${forced.license.category}); foi usado porque o administrador escolheu.`);
      if (!forced.segments.some((item) => segments.includes(item))) warnings.push(`O template "${forced.name}" foi feito para ${forced.segments.join(", ")}; o negócio parece ser ${segments[0]}.`);
      return { chosen: forced, ranked: [{ id: forced.id, name: forced.name, score: 100, reasons: ["escolha explícita do administrador"], excluded: null }], warnings, segments };
    }
    warnings.push(`O template escolhido (${prefs.forced}) não existe mais na biblioteca; a seleção automática foi usada e o motivo ficou registrado.`);
  }

  const ranked: Candidate[] = templates.map((template) => {
    const reasons: string[] = [];
    let excluded: string | null = null;
    const segmentIndex = segments.findIndex((item) => template.segments.includes(item));
    if (segmentIndex < 0) excluded = `feito para ${template.segments.join(", ")}`;
    else if (!automaticallyUsable(template)) excluded = `status "${template.status}" ou licença ${template.license.category} não liberam uso automático`;
    else if (blocked.has(template.id)) excluded = "bloqueado pelo administrador";
    else if (avoid.has(template.id)) excluded = "usado na versão anterior; pedida outra direção visual";
    let score = 0;
    if (!excluded) {
      score += segmentIndex === 0 ? 30 : 10;
      reasons.push(segmentIndex === 0 ? `feito para ${segments[0]}` : "template multissegmento");
      const quality = template.quality.score ?? 70;
      score += quality * 0.3;
      reasons.push(template.quality.score === null ? "qualidade ainda não avaliada (70 presumido)" : `qualidade ${template.quality.score}/100`);
      const hits = template.fit.keywords.filter((keyword) => new RegExp(`\\b${norm(keyword).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(text));
      if (hits.length) { score += Math.min(2, hits.length) * 12; reasons.push(`o nome/categoria combina (${hits.slice(0, 3).join(", ")})`); }
      if (facts.priceTier) {
        if (template.fit.priceTiers.includes(facts.priceTier)) { score += 15; reasons.push(`faixa de preço ${facts.priceTier}`); }
        else { score -= 12; reasons.push(`faixa de preço ${facts.priceTier} fora do perfil do template`); }
      }
      const sameCity = recent.slice(0, 40).filter((use) => use.templateId === template.id && norm(`${use.city}|${use.uf}`) === city && use.segment === business.segment);
      if (sameCity.length) { score -= 45; reasons.push(`já usado para outro ${business.segment} em ${business.city} (concorrentes não recebem o mesmo site)`); }
      const lastUses = recent.slice(0, 3).filter((use) => use.templateId === template.id).length;
      if (lastUses) { score -= lastUses * 8; reasons.push(`usado em ${lastUses} das 3 demos mais recentes`); }
      const tie = stable(`${norm(business.name)}|${template.id}`) * 6;
      score += tie;
    }
    return { id: template.id, name: template.name, score: Math.round(score * 10) / 10, reasons, excluded };
  }).sort((a, b) => (a.excluded ? 1 : 0) - (b.excluded ? 1 : 0) || b.score - a.score || a.id.localeCompare(b.id));

  const best = ranked.find((candidate) => !candidate.excluded);
  return { chosen: best ? templates.find((template) => template.id === best.id) ?? null : null, ranked, warnings, segments };
}
