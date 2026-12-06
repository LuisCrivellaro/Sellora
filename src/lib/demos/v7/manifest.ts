import { z } from "zod";
import { aspectSchema, assetIdSchema, DISPLAY_CATEGORIES, heroArchetypeSchema, IMAGE_PRESENCE, sectionFunctionSchema } from "../v6/schema";

/**
 * Sellora Demo Engine V7 — contrato de um template completo da biblioteca (`template-library/templates/<grupo>/<slug>/template.json`).
 *
 * Um template é código pronto, testado e aprovado (index.html, styles.css, script.js) com marcadores de conteúdo.
 * O motor escolhe o template, preenche os marcadores com dados do negócio (sempre escapados), aplica paleta e fontes,
 * escolhe as imagens e entrega o mesmo formato do V6 (briefing + código), que segue pelo QA, revisão e gravação do V6.
 *
 * "V7" é o nome do motor de geração; não tem relação com a versão do aplicativo (`version.json`).
 */

const text = (max: number) => z.string().trim().min(1).max(max);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const slug = z.string().regex(/^[a-z][a-z0-9-]{1,40}$/);
const semver = z.string().regex(/^\d+\.\d+\.\d+$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Nome de família do Google Fonts (letras, números e espaço). */
export const fontFamilySchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 ]{1,39}$/);

export const TEMPLATE_STATUSES = ["draft", "review", "approved", "rejected", "disabled"] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

/** Estilos visuais catalogados (seção 12 do plano V7). */
export const TEMPLATE_STYLES = [
  "luxury", "editorial", "minimalista", "cinematografico", "brutalista", "neo-brutalista", "moderno", "corporativo-premium", "organico",
  "artesanal", "retro", "vintage", "urbano", "esportivo", "tecnologico", "imersivo", "fotografico", "tipografico", "sofisticado", "interativo",
] as const;

/** Grupos de segmento da biblioteca (seção 11). `hamburgueria` é subsegmento de restaurantes no CRM. */
export const TEMPLATE_SEGMENTS = [
  "hamburgueria", "restaurante", "advocacia", "clinica", "barbearia", "estetica", "academia", "imobiliaria", "cafeteria", "automotivo", "servicos", "multissegmento",
] as const;
export type TemplateSegment = (typeof TEMPLATE_SEGMENTS)[number];

/** Dados que uma seção exige para aparecer (sem eles, a seção é omitida ou mostra a alternativa honesta). */
export const SECTION_REQUIREMENTS = ["menu", "hours", "address", "instagram", "phone"] as const;
export type SectionRequirement = (typeof SECTION_REQUIREMENTS)[number];

const sectionSchema = z.object({
  id: slug,
  function: sectionFunctionSchema,
  label: text(60),
  required: z.boolean(),
  /** Sem estes dados a seção some (se opcional) ou usa a alternativa prevista no HTML (`<!--@else-->`). */
  requires: z.array(z.enum(SECTION_REQUIREMENTS)).max(3).default([]),
  /** Imagem principal da seção (vai para o briefing e para a comparação de originalidade). */
  image: assetIdSchema.nullable().default(null),
}).strict();

/**
 * Campo de texto preenchido por IA (ou pelo padrão determinístico). `default` aceita `{name}`, `{city}` e `{uf}`.
 * A orientação vai para o modelo só deste campo, nunca a biblioteca inteira.
 */
const slotSchema = z.object({
  key: z.string().regex(/^[a-z][a-zA-Z0-9]{1,30}$/),
  label: text(60),
  min: z.number().int().min(0).max(400).default(0),
  max: z.number().int().min(4).max(600),
  required: z.boolean().default(true),
  default: text(600),
  /** Versão do padrão para negócio sem telefone válido (sem WhatsApp nem ligação). Obrigatória quando o padrão fala em WhatsApp. */
  defaultNoPhone: text(600).optional(),
  guidance: text(400),
}).strict();

/** Vaga de imagem: especificação para o Codex e uma foto de amostra licenciada (prévia e alternativa sem Codex). */
const imageSlotSchema = z.object({
  id: assetIdSchema,
  role: text(120),
  aspect: aspectSchema,
  /** Ordem de prioridade para o orçamento de imagens geradas (1 = mais importante). */
  priority: z.number().int().min(1).max(20),
  presence: z.enum(IMAGE_PRESENCE),
  subject: text(200),
  light: text(160),
  framing: text(160),
  alt: text(200),
  /** Caminho dentro da pasta do template (ex.: `sample/hero.webp`). */
  sample: z.string().regex(/^sample\/[a-z0-9-]+\.(webp|jpg|png)$/),
  sampleSource: z.url(),
}).strict();

const paletteSchema = z.object({
  id: slug, label: text(40),
  colors: z.object({ bg: hex, surface: hex, ink: hex, muted: hex, accent: hex, accentInk: hex, line: hex }).strict(),
}).strict();

const fontPairSchema = z.object({
  id: slug,
  display: fontFamilySchema, displayCategory: z.enum(DISPLAY_CATEGORIES), displayWeights: z.array(z.number().int().min(100).max(900)).min(1).max(4),
  displayItalic: z.boolean().default(false),
  body: fontFamilySchema, bodyWeights: z.array(z.number().int().min(100).max(900)).min(1).max(4),
}).strict();

const licenseSchema = z.object({
  /** A: código livre para uso comercial · B: com restrições · C: só referência visual (implementação original) · D: pago · E: inadequado. */
  category: z.enum(["A", "B", "C", "D", "E"]),
  code: text(200),
  origin: text(300),
  fonts: text(200),
  images: text(300),
  icons: text(160),
  notes: z.string().max(600).default(""),
}).strict();

const qualitySchema = z.object({
  /** Nota 0–100 do Sellora Quality Score; null = ainda não avaliado (nunca inventar). */
  score: z.number().min(0).max(100).nullable(),
  reviewer: z.enum(["humano", "automatico"]).nullable(),
  reviewedAt: date.nullable(),
  notes: z.string().max(800).default(""),
}).strict();

/** Campos que todo template tem: alimentam o briefing, o resumo da demo e a comparação de originalidade. */
/** Fala em canal de telefone: proibido no texto quando o cadastro não tem telefone válido. */
export const PHONE_TALK = /whats|zap\b|wpp|ligue|ligação|ligacao|telefone|chame no/i;

export const REQUIRED_SLOTS = ["headline", "subheadline", "ctaPrimary", "message"] as const;

export const templateManifestSchema = z.object({
  $schema: z.string().optional(),
  id: slug,
  name: text(60),
  version: semver,
  engine: z.literal("v7"),
  status: z.enum(TEMPLATE_STATUSES),
  segments: z.array(z.enum(TEMPLATE_SEGMENTS)).min(1).max(4),
  styles: z.array(z.enum(TEMPLATE_STYLES)).min(1).max(4),
  description: text(400),
  concept: text(400),
  /** Para quem o template funciona e para quem não funciona: usado na seleção e mostrado ao administrador. */
  fit: z.object({
    priceTiers: z.array(z.enum(["popular", "medio", "premium"])).min(1).max(3),
    keywords: z.array(z.string().trim().min(2).max(30)).max(30),
    goodFor: text(300),
    avoidFor: text(300),
  }).strict(),
  hero: heroArchetypeSchema,
  heroComposition: text(240),
  signatureMoment: text(300),
  mobileComposition: text(240),
  imageStyle: text(300),
  motion: z.enum(["calma", "moderada", "expressiva"]),
  motionPlan: text(300),
  tone: text(200),
  sections: z.array(sectionSchema).min(3).max(12),
  slots: z.array(slotSchema).min(3).max(40),
  images: z.array(imageSlotSchema).min(1).max(12),
  palettes: z.array(paletteSchema).min(1).max(6),
  fonts: z.array(fontPairSchema).min(1).max(4),
  components: z.array(slug).max(30).default([]),
  dependencies: z.array(text(120)).max(10).default([]),
  license: licenseSchema,
  quality: qualitySchema,
  changelog: z.array(z.object({ version: semver, date, notes: text(400) }).strict()).min(1).max(50),
}).strict().superRefine((manifest, ctx) => {
  const unique = (values: string[], label: string) => {
    const seen = new Set<string>();
    for (const value of values) {
      if (seen.has(value)) ctx.addIssue({ code: "custom", message: `${label} repetido: ${value}` });
      seen.add(value);
    }
  };
  unique(manifest.sections.map((section) => section.id), "id de seção");
  unique(manifest.slots.map((slot) => slot.key), "campo de texto");
  unique(manifest.images.map((image) => image.id), "imagem");
  unique(manifest.palettes.map((palette) => palette.id), "paleta");
  unique(manifest.fonts.map((pair) => pair.id), "par de fontes");
  if (manifest.sections[0]?.function !== "hero") ctx.addIssue({ code: "custom", message: "A primeira seção precisa ter a função hero." });
  if (!manifest.sections.some((section) => section.function === "contato")) ctx.addIssue({ code: "custom", message: "O template precisa de uma seção de contato." });
  for (const slot of manifest.slots) if (slot.default.length > slot.max + 40) ctx.addIssue({ code: "custom", message: `Padrão do campo ${slot.key} maior que o limite.` });
  for (const slot of manifest.slots) if (slot.key !== "message" && PHONE_TALK.test(slot.default) && (!slot.defaultNoPhone || PHONE_TALK.test(slot.defaultNoPhone))) ctx.addIssue({ code: "custom", message: `O padrão do campo ${slot.key} fala em WhatsApp/telefone: defina defaultNoPhone sem canal de telefone.` });
  for (const key of REQUIRED_SLOTS) if (!manifest.slots.some((slot) => slot.key === key)) ctx.addIssue({ code: "custom", message: `Campo obrigatório ausente: ${key}.` });
  const imageIds = new Set(manifest.images.map((image) => image.id));
  for (const section of manifest.sections) if (section.image && !imageIds.has(section.image)) ctx.addIssue({ code: "custom", message: `A seção ${section.id} usa a imagem inexistente ${section.image}.` });
  if (manifest.changelog[0]?.version !== manifest.version) ctx.addIssue({ code: "custom", message: "A primeira entrada do changelog precisa ser a versão atual." });
});
export type TemplateManifest = z.infer<typeof templateManifestSchema>;
export type TemplateSlot = TemplateManifest["slots"][number];
export type TemplateImageSlot = TemplateManifest["images"][number];
export type TemplatePalette = TemplateManifest["palettes"][number];
export type TemplateFontPair = TemplateManifest["fonts"][number];

/** Só templates aprovados, com licença A/B/C e nota registrada entram na seleção automática de demos comerciais. */
export function automaticallyUsable(manifest: TemplateManifest): boolean {
  return manifest.status === "approved" && ["A", "B", "C"].includes(manifest.license.category);
}
