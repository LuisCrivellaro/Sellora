import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { postprocessSite, type ProcessedSite } from "../v6/postprocess";
import type { SiteBrief } from "../v6/schema";
import { NO_FACTS, confirmedFactsSchema, defaultCopy, type ConfirmedFacts, type RenderImage, type V7Business, type V7Content } from "./content";
import { renderSite, templateBrief, usedImages } from "./build";
import type { LoadedTemplate } from "./library";

/**
 * Prévia de um template com conteúdo fictício e as fotos de amostra licenciadas da pasta do template.
 * É o mesmo caminho da geração real (render → pós-processamento V6 → QA), sem IA e sem gerar imagem: serve para
 * os testes da biblioteca, para as capturas em `previews/` e para o administrador avaliar antes de aprovar.
 */

/** Negócios fictícios usados nas prévias (nomes inventados; nenhum lead real). */
export const PREVIEW_BUSINESSES: Record<string, V7Business> = {
  hamburgueria: { name: "Brasa Burger Co.", city: "Campinas", uf: "SP", segment: "restaurantes", category: "Hamburgueria" },
};
/** Telefone fictício só para montar o link de WhatsApp da prévia (nenhuma mensagem é enviada). */
export const PREVIEW_PHONE = "(19) 99999-0000";

/** Fatos completos de exemplo para testar o template com todas as seções opcionais ligadas. */
export const FULL_FACTS: ConfirmedFacts = confirmedFactsSchema.parse({
  neighborhood: "Cambuí",
  address: "Rua Exemplo, 100, Cambuí, Campinas, SP",
  instagram: "@brasaburger.exemplo",
  hours: [{ days: "Terça a sexta", time: "18h às 23h" }, { days: "Sábado e domingo", time: "12h às 23h30" }],
  menu: [
    { name: "Smash simples", description: "Pão de batata, carne prensada e queijo prato.", price: "R$ 24,90" },
    { name: "Smash duplo", description: "Duas carnes, cheddar e cebola na chapa.", price: "R$ 32,90" },
    { name: "Bacon na chapa", description: "Carne, bacon em tiras, queijo e molho da casa.", price: "R$ 34,90" },
    { name: "Batata da casa", description: "Porção média com sal e páprica.", price: "R$ 18,00" },
  ],
  priceTier: "medio",
});

export interface PreviewOptions {
  business?: V7Business;
  facts?: ConfirmedFacts;
  phone?: string | null;
  palette?: string;
  fonts?: string;
  exampleContent?: boolean;
  copy?: Record<string, string>;
}
export interface PreviewSite { content: V7Content; processed: ProcessedSite; brief: SiteBrief; assets: string[]; images: Record<string, { file: string; width: number; height: number }> }

/** Dimensões reais das amostras (lidas do arquivo; nunca as nominais). */
async function sampleImages(template: LoadedTemplate) {
  const { default: sharp } = await import("sharp");
  const out: Record<string, { file: string; width: number; height: number; alt: string }> = {};
  for (const image of template.manifest.images) {
    const file = path.resolve(template.dir, image.sample);
    if (!file.startsWith(path.resolve(template.dir) + path.sep)) throw new Error(`amostra fora do template: ${image.sample}`);
    const meta = await sharp(file).metadata();
    out[image.id] = { file, width: meta.width ?? 1200, height: meta.height ?? 1200, alt: image.alt };
  }
  return out;
}

export async function previewSite(template: LoadedTemplate, options: PreviewOptions = {}): Promise<PreviewSite> {
  const { manifest } = template;
  const business = options.business ?? PREVIEW_BUSINESSES[manifest.segments[0]] ?? PREVIEW_BUSINESSES.hamburgueria;
  const samples = await sampleImages(template);
  const images: Record<string, RenderImage> = Object.fromEntries(Object.entries(samples).map(([id, sample]) => [id, { id, src: `assets/${id}.webp`, alt: sample.alt, width: sample.width, height: sample.height }]));
  const phone = options.phone === undefined ? PREVIEW_PHONE : options.phone;
  const content: V7Content = {
    business,
    facts: options.facts ?? NO_FACTS,
    copy: { ...defaultCopy(manifest, business, !!phone), ...(options.copy ?? {}) },
    palette: manifest.palettes.find((item) => item.id === options.palette) ?? manifest.palettes[0],
    fonts: manifest.fonts.find((item) => item.id === options.fonts) ?? manifest.fonts[0],
    images,
    hasPhone: !!phone,
    exampleContent: options.exampleContent ?? true,
  };
  const code = renderSite(template, content);
  const used = usedImages(template, code);
  const assets = used.map((id) => `assets/${id}.webp`);
  const processed = postprocessSite({ code, business, phone: phone ?? "", assets: new Map(used.map((id) => [id, `assets/${id}.webp`])) });
  const brief = templateBrief(template, content, used);
  return { content, processed, brief, assets, images: Object.fromEntries(used.map((id) => [id, samples[id]])) };
}

/** Grava a prévia como um site estático (index.html, styles.css, script.js, assets/) pronto para o QA em navegador. */
export async function writePreview(site: PreviewSite, dir: string): Promise<void> {
  await mkdir(path.join(dir, "assets"), { recursive: true });
  await writeFile(path.join(dir, "index.html"), site.processed.html);
  await writeFile(path.join(dir, "styles.css"), site.processed.css);
  if (site.processed.js) await writeFile(path.join(dir, "script.js"), site.processed.js);
  for (const [id, image] of Object.entries(site.images)) await copyFile(image.file, path.join(dir, "assets", `${id}.webp`));
}
