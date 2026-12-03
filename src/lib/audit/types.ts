import { z } from "zod";

/**
 * Auditoria de site de um lead (Fase 1A). Tudo o que entra no relatório é medido ou lido da página;
 * o que não pôde ser medido fica como `unknown` e não conta na nota. Aparência não recebe nota automática.
 */

export const auditCategories = ["performance", "mobile", "seo", "contact", "technical"] as const;
export type AuditCategory = (typeof auditCategories)[number];

export const CATEGORY_LABEL: Record<AuditCategory, string> = {
  performance: "Velocidade no celular",
  mobile: "Celular e responsividade",
  seo: "SEO básico",
  contact: "Contato e conversão",
  technical: "Técnico e confiança",
};

export type CheckStatus = "pass" | "warn" | "fail" | "unknown";

export const checkSchema = z.object({
  id: z.string(),
  category: z.enum(auditCategories),
  label: z.string(),
  status: z.enum(["pass", "warn", "fail", "unknown"]),
  /** Valor medido, legível ("4,8 s", "3 de 12 imagens"). */
  value: z.string(),
  /** O que precisa mudar (só para warn/fail). */
  recommendation: z.string().nullable(),
  /** Frase comercial verificada, para usar na abordagem (só quando há evidência). */
  pitch: z.string().nullable(),
  weight: z.number().positive(),
});
export type AuditCheck = z.infer<typeof checkSchema>;

/** Medições brutas de uma passagem do navegador (desktop ou celular). */
export const passSchema = z.object({
  viewport: z.object({ width: z.number(), height: z.number(), mobile: z.boolean() }),
  throttled: z.boolean(),
  status: z.number().nullable(),
  finalUrl: z.string().nullable(),
  timing: z.object({
    ttfbMs: z.number().nullable(),
    fcpMs: z.number().nullable(),
    lcpMs: z.number().nullable(),
    domContentLoadedMs: z.number().nullable(),
    loadMs: z.number().nullable(),
    cls: z.number().nullable(),
  }),
  network: z.object({ requests: z.number(), bytes: z.number(), imageBytes: z.number(), scriptBytes: z.number(), blockedPrivate: z.number(), mixedContent: z.number(), failed: z.number() }),
  dom: z.object({
    title: z.string().nullable(),
    metaDescription: z.string().nullable(),
    lang: z.string().nullable(),
    viewportMeta: z.string().nullable(),
    canonical: z.boolean(),
    noindex: z.boolean(),
    h1: z.array(z.string()),
    ogTitle: z.boolean(),
    jsonLdTypes: z.array(z.string()),
    images: z.number(),
    imagesWithoutAlt: z.number(),
    brokenImages: z.number(),
    overflowPx: z.number(),
    smallText: z.number(),
    smallTaps: z.number(),
    telLinks: z.number(),
    whatsappLinks: z.number(),
    mailtoLinks: z.number(),
    mapsLinks: z.number(),
    forms: z.number(),
    ctaAboveFold: z.array(z.string()),
    copyrightYear: z.number().nullable(),
    words: z.number(),
    loremIpsum: z.boolean(),
    favicon: z.boolean(),
    generator: z.string().nullable(),
    jquery: z.string().nullable(),
  }),
  jsErrors: z.array(z.string()),
});
export type AuditPass = z.infer<typeof passSchema>;

export const auditReportSchema = z.object({
  id: z.uuid(),
  leadId: z.string().nullable(),
  url: z.string(),
  finalUrl: z.string().nullable(),
  createdAt: z.string(),
  durationMs: z.number(),
  /** O navegador rodou? Sem ele, só as checagens HTTP. */
  browser: z.object({ executed: z.boolean(), name: z.string().nullable(), reason: z.string().nullable() }),
  http: z.object({
    reachable: z.boolean(),
    status: z.number().nullable(),
    https: z.boolean(),
    redirectsToHttps: z.boolean().nullable(),
    error: z.string().nullable(),
    blocked: z.boolean(),
    robotsTxt: z.boolean().nullable(),
    sitemap: z.boolean().nullable(),
    freeHost: z.string().nullable(),
  }),
  desktop: passSchema.nullable(),
  mobile: passSchema.nullable(),
  checks: z.array(checkSchema),
  scores: z.record(z.string(), z.number().nullable()),
  overall: z.number().nullable(),
  /** Imagens gravadas ao lado do relatório. */
  shots: z.array(z.object({ name: z.string(), label: z.string(), width: z.number(), height: z.number() })),
  limitations: z.array(z.string()),
});
export type AuditReport = z.infer<typeof auditReportSchema>;

export interface AuditSummary {
  id: string;
  leadId: string | null;
  url: string;
  createdAt: string;
  overall: number | null;
  scores: Record<string, number | null>;
  failed: number;
  browser: boolean;
  /** Arquivo da captura de computador (ex.: "desktop.webp"), ou null sem navegador. */
  desktopShot: string | null;
}

export const summarizeAudit = (r: AuditReport): AuditSummary => ({
  id: r.id, leadId: r.leadId, url: r.url, createdAt: r.createdAt, overall: r.overall, scores: r.scores,
  failed: r.checks.filter((c) => c.status === "fail").length, browser: r.browser.executed,
  desktopShot: r.shots.find((s) => /^desktop\.(webp|png)$/.test(s.name))?.name ?? null,
});

/* ── Comparação antes/depois (Fase 1B): site atual × demo V6, mesmo motor e mesmas passagens ── */

const statusSchema = z.enum(["pass", "warn", "fail", "unknown"]);
const shotSchema = z.object({ name: z.string(), label: z.string(), width: z.number(), height: z.number() });
const scoreSetSchema = z.object({ scores: z.record(z.string(), z.number().nullable()), overall: z.number().nullable() });

export const comparisonRowSchema = z.object({
  id: z.string(),
  category: z.enum(auditCategories),
  label: z.string(),
  before: z.object({ status: statusSchema, value: z.string() }).nullable(),
  after: z.object({ status: statusSchema, value: z.string() }).nullable(),
  /** Medido igual dos dois lados? Só esses entram na nota comparável e nos fatos. */
  comparable: z.boolean(),
  /** Motivo de ficar fora da comparação ou ressalva da medição. */
  note: z.string().nullable(),
  change: z.enum(["better", "worse", "same"]).nullable(),
  weight: z.number().positive(),
});
export type ComparisonRow = z.infer<typeof comparisonRowSchema>;

export const comparisonReportSchema = z.object({
  id: z.uuid(),
  leadId: z.string().nullable(),
  createdAt: z.string(),
  durationMs: z.number(),
  /** Auditoria do site atual usada como "antes" (null: o estabelecimento não tem site cadastrado). */
  before: z.object({
    auditId: z.uuid(),
    url: z.string(),
    finalUrl: z.string().nullable(),
    createdAt: z.string(),
    reused: z.boolean(),
    browser: z.object({ executed: z.boolean(), reason: z.string().nullable() }),
    overall: z.number().nullable(),
    shots: z.array(shotSchema),
  }).nullable(),
  /** Demo V6 medida num servidor temporário deste computador, com as mesmas passagens do navegador. */
  demo: z.object({
    siteId: z.uuid(),
    title: z.string().nullable(),
    browser: z.object({ executed: z.boolean(), name: z.string().nullable(), reason: z.string().nullable() }),
    desktop: passSchema.nullable(),
    mobile: passSchema.nullable(),
    checks: z.array(checkSchema),
    shots: z.array(shotSchema),
  }),
  rows: z.array(comparisonRowSchema),
  /** Notas calculadas só sobre os itens medidos igual dos dois lados. */
  comparable: z.object({ count: z.number(), before: scoreSetSchema.nullable(), after: scoreSetSchema }),
  facts: z.array(z.string()),
  limitations: z.array(z.string()),
});
export type ComparisonReport = z.infer<typeof comparisonReportSchema>;

export interface ComparisonSummary {
  id: string;
  leadId: string | null;
  siteId: string;
  createdAt: string;
  before: number | null;
  after: number | null;
  count: number;
}

export const summarizeComparison = (r: ComparisonReport): ComparisonSummary => ({
  id: r.id, leadId: r.leadId, siteId: r.demo.siteId, createdAt: r.createdAt,
  before: r.comparable.before?.overall ?? null, after: r.comparable.after.overall, count: r.comparable.count,
});
