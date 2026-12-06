import { z } from "zod";
import type { TemplateFontPair, TemplateManifest, TemplatePalette, TemplateSegment } from "./manifest";
import { PHONE_TALK } from "./manifest";

/**
 * Conteúdo de uma demo V7: o que o template recebe. Três origens, nunca misturadas sem aviso:
 *  - confirmado: dados do cadastro e fatos informados pelo administrador (cardápio, horários, endereço, Instagram);
 *  - escrito: textos dos campos do template (IA ou padrão determinístico), sem fatos novos;
 *  - exemplo: itens genéricos da categoria para mostrar ao dono como a seção fica, SEMPRE com rótulo visível
 *    "exemplo" na própria seção e sem preço. Pode ser desligado (`exampleContent: false`): a seção some.
 */

const text = (max: number) => z.string().trim().min(1).max(max);

/** Fatos confirmados pelo administrador para este lead. Tudo opcional: o padrão é "não sabemos". */
export const confirmedFactsSchema = z.object({
  neighborhood: text(60).nullable().default(null),
  address: text(160).nullable().default(null),
  instagram: z.string().trim().regex(/^@?[A-Za-z0-9._]{1,30}$/).nullable().default(null),
  hours: z.array(z.object({ days: text(40), time: text(40) }).strict()).max(8).default([]),
  menu: z.array(z.object({ name: text(60), description: text(160).nullable().default(null), price: z.string().trim().regex(/^R\$\s?\d{1,4}(,\d{2})?$/).nullable().default(null) }).strict()).max(16).default([]),
  priceTier: z.enum(["popular", "medio", "premium"]).nullable().default(null),
}).strict();
export type ConfirmedFacts = z.infer<typeof confirmedFactsSchema>;
export const NO_FACTS: ConfirmedFacts = confirmedFactsSchema.parse({});

export interface V7Business { name: string; city: string; uf: string; segment: string; category?: string }

/** Itens genéricos por grupo: só nomes que a categoria implica, sem preço, sem "nosso", sem prometer que a casa faz. */
const EXAMPLE_MENUS: Partial<Record<TemplateSegment, { name: string; description: string }[]>> = {
  hamburgueria: [
    { name: "Smash clássico", description: "Pão, blend prensado na chapa, queijo e molho da casa." },
    { name: "Duplo com cheddar", description: "Duas carnes, cheddar derretido e cebola na chapa." },
    { name: "Bacon e cebola caramelizada", description: "Blend, bacon crocante e cebola cozida devagar." },
    { name: "Frango empanado", description: "Sobrecoxa crocante, salada e maionese temperada." },
    { name: "Vegetariano", description: "Hambúrguer de grão, queijo e salada fresca." },
    { name: "Batata frita", description: "Porção para dividir, com sal e páprica." },
  ],
};

export const EXAMPLE_NOTE = "Exemplo para a demonstração: os itens e preços reais entram quando a casa enviar o cardápio.";

const fill = (template: string, business: V7Business) => template.replace(/\{(name|city|uf)\}/g, (_, key: "name" | "city" | "uf") => business[key]);

/** Textos padrão do template, já com nome e cidade (usados sem IA e como alternativa quando a IA falha). */
export { PHONE_TALK };

/** Textos padrão do template (sem telefone válido, usa a versão sem WhatsApp de cada campo). */
export function defaultCopy(manifest: TemplateManifest, business: V7Business, hasPhone = true): Record<string, string> {
  return Object.fromEntries(manifest.slots.map((slot) => [slot.key, fill(!hasPhone && slot.defaultNoPhone ? slot.defaultNoPhone : slot.default, business).slice(0, slot.max)]));
}

/** Valida textos escritos pela IA contra os limites do template; campo inválido volta ao padrão (e é registrado). */
export function mergeCopy(manifest: TemplateManifest, business: V7Business, written: Record<string, string> | null, hasPhone = true): { copy: Record<string, string>; replaced: string[] } {
  const base = defaultCopy(manifest, business, hasPhone);
  if (!written) return { copy: base, replaced: [] };
  const replaced: string[] = [];
  const copy = { ...base };
  for (const slot of manifest.slots) {
    const value = written[slot.key]?.replace(/\s+/g, " ").trim();
    if (value && value.length >= slot.min && value.length <= slot.max && !/[<>{}]/.test(value) && (hasPhone || slot.key === "message" || !PHONE_TALK.test(value))) copy[slot.key] = value;
    else replaced.push(slot.key);
  }
  return { copy, replaced };
}

/** Link do Google Fonts só com as famílias e pesos do par escolhido (nomes validados pelo schema). */
export function googleFontsHref(pair: TemplateFontPair): string {
  const family = (name: string, weights: number[], italic: boolean) => {
    const sorted = [...new Set(weights)].sort((a, b) => a - b);
    const axis = italic ? `ital,wght@${[...sorted.map((w) => `0,${w}`), ...sorted.map((w) => `1,${w}`)].join(";")}` : `wght@${sorted.join(";")}`;
    return `family=${name.replace(/ /g, "+")}:${axis}`;
  };
  const families = pair.display === pair.body
    ? [family(pair.display, [...pair.displayWeights, ...pair.bodyWeights], pair.displayItalic)]
    : [family(pair.display, pair.displayWeights, pair.displayItalic), family(pair.body, pair.bodyWeights, false)];
  return `https://fonts.googleapis.com/css2?${families.join("&")}&display=swap`;
}

export interface RenderImage { id: string; src: string; alt: string; width: number; height: number }

export interface V7Content {
  business: V7Business;
  facts: ConfirmedFacts;
  copy: Record<string, string>;
  palette: TemplatePalette;
  fonts: TemplateFontPair;
  images: Record<string, RenderImage>;
  hasPhone: boolean;
  /** Permite seções com conteúdo de exemplo rotulado (padrão: sim, para demos comerciais). */
  exampleContent: boolean;
}

const initials = (name: string) => name.split(/\s+/).filter((word) => /^[A-Za-zÀ-ÿ0-9]/.test(word) && !/^(d[aeo]s?|e|&)$/i.test(word)).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("") || name.slice(0, 1).toUpperCase();

/**
 * Contexto entregue ao renderizador. Contém só o que o template pode mostrar: o telefone nunca entra
 * (o template usa `{{WHATSAPP_LINK}}` etc., trocados no pós-processamento).
 */
export function renderContext(manifest: TemplateManifest, content: V7Content) {
  const { business, facts } = content;
  const segment = manifest.segments[0];
  const confirmedMenu = facts.menu.map((item) => ({ name: item.name, description: item.description ?? "", price: item.price ?? "" }));
  const example = !confirmedMenu.length && content.exampleContent ? (EXAMPLE_MENUS[segment] ?? []) : [];
  const menuItems = confirmedMenu.length ? confirmedMenu : example.map((item) => ({ ...item, price: "" }));
  const handle = facts.instagram ? facts.instagram.replace(/^@/, "") : null;
  const place = facts.neighborhood ? `${facts.neighborhood}, ${business.city}` : `${business.city}, ${business.uf}`;
  return {
    business: { name: business.name, city: business.city, uf: business.uf, place, initials: initials(business.name), neighborhood: facts.neighborhood ?? "", address: facts.address ?? "" },
    copy: content.copy,
    menu: { items: menuItems, confirmed: confirmedMenu.length > 0, example: example.length > 0, exampleNote: EXAMPLE_NOTE, hasPrices: confirmedMenu.some((item) => item.price) },
    hours: { lines: facts.hours },
    instagram: handle ? { handle: `@${handle}`, url: `https://www.instagram.com/${handle}/` } : null,
    has: { menu: menuItems.length > 0, hours: facts.hours.length > 0, address: !!facts.address, instagram: !!handle, phone: content.hasPhone, neighborhood: !!facts.neighborhood },
    images: content.images,
    palette: content.palette.colors,
    fonts: { display: content.fonts.display, body: content.fonts.body, href: googleFontsHref(content.fonts) },
    year: String(new Date().getFullYear()),
  };
}
export type RenderContext = ReturnType<typeof renderContext>;

/** Requisitos de seção atendidos por este conteúdo (para escolher seções e explicar ao administrador). */
export function availableData(content: Pick<V7Content, "facts" | "hasPhone" | "exampleContent">, segment: TemplateSegment) {
  return {
    menu: content.facts.menu.length > 0 || (content.exampleContent && !!EXAMPLE_MENUS[segment]),
    hours: content.facts.hours.length > 0,
    address: !!content.facts.address,
    instagram: !!content.facts.instagram,
    phone: content.hasPhone,
  };
}

/** Instagram do CRM vira fato confirmado (foi cadastrado pelo administrador). */
export function factsFromLead(lead: { instagram?: string | null }, extra: Partial<ConfirmedFacts> = {}): ConfirmedFacts {
  const raw = lead.instagram?.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "") ?? "";
  const instagram = /^@?[A-Za-z0-9._]{1,30}$/.test(raw) ? raw : null;
  return confirmedFactsSchema.parse({ instagram, ...extra });
}

/** Textos que vêm de fatos confirmados: o QA estático não os trata como fato inventado (preço, horário, endereço). */
export function confirmedTexts(facts: ConfirmedFacts): string[] {
  return [
    facts.neighborhood, facts.address, facts.instagram ? `@${facts.instagram.replace(/^@/, "")}` : null,
    ...facts.hours.flatMap((line) => [line.days, line.time]),
    ...facts.menu.flatMap((item) => [item.name, item.description, item.price]),
  ].filter((item): item is string => !!item);
}
