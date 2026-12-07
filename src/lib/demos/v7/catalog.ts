import { existsSync } from "node:fs";
import path from "node:path";
import { readDecisions, applyDecisions, type TemplateDecision } from "./decisions";
import { loadLibrary } from "./library";
import type { TemplateStatus } from "./manifest";

/** Resumo de um template para a tela Leads → Modelos (sem HTML/CSS e sem caminhos do disco). */
export interface TemplateSummary {
  id: string;
  name: string;
  group: string;
  version: string;
  /** Status efetivo (decisão do dono para esta versão, ou o do manifesto). */
  status: TemplateStatus;
  decision: TemplateDecision | null;
  segments: string[];
  styles: string[];
  description: string;
  concept: string;
  goodFor: string;
  avoidFor: string;
  priceTiers: string[];
  hero: string;
  motion: string;
  sections: { id: string; label: string; required: boolean; requires: string[] }[];
  imageSlots: number;
  palettes: { id: string; label: string; colors: string[] }[];
  fonts: { id: string; label: string }[];
  license: { category: string; code: string; images: string; fonts: string; notes: string };
  quality: { score: number | null; reviewer: string | null; reviewedAt: string | null; notes: string };
  changelog: { version: string; date: string; notes: string }[];
  previews: { desktop: string | null; mobile: string | null; full: string | null };
}

export const PREVIEW_KINDS = ["desktop", "mobile", "full"] as const;
export type PreviewKind = (typeof PREVIEW_KINDS)[number];

export async function templateCatalog(root = process.cwd()): Promise<{ templates: TemplateSummary[]; errors: { path: string; message: string }[] }> {
  const raw = await loadLibrary(root);
  const decisions = await readDecisions();
  const decided = applyDecisions(raw, decisions);
  const templates = decided.templates.map(({ manifest: m, group, dir }): TemplateSummary => {
    const preview = (kind: PreviewKind) => (existsSync(path.join(/*turbopackIgnore: true*/ dir, "previews", `${kind}.webp`)) ? `/api/demos/templates/${m.id}/preview?kind=${kind}&v=${encodeURIComponent(m.version)}` : null);
    return {
      id: m.id, name: m.name, group, version: m.version, status: m.status, decision: decisions.items[m.id] ?? null,
      segments: m.segments, styles: m.styles, description: m.description, concept: m.concept,
      goodFor: m.fit.goodFor, avoidFor: m.fit.avoidFor, priceTiers: m.fit.priceTiers, hero: m.hero, motion: m.motion,
      sections: m.sections.map((s) => ({ id: s.id, label: s.label, required: s.required, requires: s.requires })),
      imageSlots: m.images.length,
      palettes: m.palettes.map((p) => ({ id: p.id, label: p.label, colors: [p.colors.bg, p.colors.surface, p.colors.ink, p.colors.accent] })),
      fonts: m.fonts.map((f) => ({ id: f.id, label: f.display === f.body ? f.display : `${f.display} + ${f.body}` })),
      license: { category: m.license.category, code: m.license.code, images: m.license.images, fonts: m.license.fonts, notes: m.license.notes },
      quality: { score: m.quality.score, reviewer: m.quality.reviewer, reviewedAt: m.quality.reviewedAt, notes: m.quality.notes },
      changelog: m.changelog.slice(0, 5),
      previews: { desktop: preview("desktop"), mobile: preview("mobile"), full: preview("full") },
    };
  });
  return { templates, errors: decided.errors };
}

/** Caminho da prévia de um template, só para ids da biblioteca e tipos conhecidos (nunca um caminho vindo da requisição). */
export async function templatePreviewFile(id: string, kind: string, root = process.cwd()): Promise<string | null> {
  if (!(PREVIEW_KINDS as readonly string[]).includes(kind)) return null;
  const { templates } = await loadLibrary(root);
  const template = templates.find((item) => item.manifest.id === id);
  if (!template) return null;
  const file = path.join(/*turbopackIgnore: true*/ template.dir, "previews", `${kind}.webp`);
  return existsSync(file) ? file : null;
}
