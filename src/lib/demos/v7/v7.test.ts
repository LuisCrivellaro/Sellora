import { describe, expect, it } from "vitest";
import { confirmedFactsSchema, confirmedTexts, defaultCopy, EXAMPLE_NOTE, mergeCopy, NO_FACTS, renderContext, type V7Content } from "./content";
import { activeSections, copySchema, copyPrompt } from "./build";
import { automaticallyUsable, templateManifestSchema, type TemplateManifest } from "./manifest";
import { parseTemplate, renderTemplate, templatePaths, TemplateRenderError } from "./render";
import { selectTemplate, templateSegmentsFor, type TemplateUse } from "./select";

/** Manifesto mínimo válido para testar regras sem depender da biblioteca em disco. */
function manifest(overrides: Partial<Record<string, unknown>> = {}): TemplateManifest {
  return templateManifestSchema.parse({
    id: "teste", name: "Teste", version: "1.0.0", engine: "v7", status: "approved", segments: ["hamburgueria"], styles: ["moderno"],
    description: "Template de teste com descrição suficiente.", concept: "Conceito de teste com texto suficiente.",
    fit: { priceTiers: ["medio"], keywords: ["smash"], goodFor: "Testes.", avoidFor: "Produção." },
    hero: "grade", heroComposition: "Composição de teste.", signatureMoment: "Momento de teste.", mobileComposition: "Composição móvel de teste.",
    imageStyle: "Fotografia de teste.", motion: "moderada", motionPlan: "Plano de movimento de teste.", tone: "direto",
    sections: [
      { id: "inicio", function: "hero", label: "Abertura", required: true, requires: [], image: "hero" },
      { id: "cardapio", function: "oferta", label: "Cardápio", required: false, requires: ["menu"], image: null },
      { id: "horas", function: "localizacao", label: "Horários", required: false, requires: ["hours"], image: null },
      { id: "contato", function: "contato", label: "Contato", required: true, requires: [], image: null },
    ],
    slots: [
      { key: "headline", label: "Título", max: 60, default: "Hambúrguer em {city}", guidance: "Título." },
      { key: "subheadline", label: "Frase", max: 160, default: "Peça pelo WhatsApp.", defaultNoPhone: "Passe aqui.", guidance: "Frase." },
      { key: "ctaPrimary", label: "Botão", max: 28, default: "Pedir no WhatsApp", defaultNoPhone: "Ver como chegar", guidance: "Botão." },
      { key: "message", label: "Mensagem", max: 400, default: "Olá! Montei uma demonstração para a {name}. Nada foi publicado. Posso mandar?", guidance: "Mensagem." },
    ],
    images: [{ id: "hero", role: "hero", aspect: "4:5", priority: 1, presence: "sem-pessoas", subject: "hambúrguer", light: "lateral", framing: "close", alt: "Hambúrguer", sample: "sample/hero.webp", sampleSource: "https://images.unsplash.com/photo-1" }],
    palettes: [{ id: "paleta", label: "Paleta", colors: { bg: "#111111", surface: "#1a1a1a", ink: "#f5f5f5", muted: "#bbbbbb", accent: "#ffd23f", accentInk: "#111111", line: "#333333" } }],
    fonts: [{ id: "fonte", display: "Anton", displayCategory: "condensada", displayWeights: [400], displayItalic: false, body: "Archivo", bodyWeights: [400, 600] }],
    components: [], dependencies: [],
    license: { category: "C", code: "Original.", origin: "Original.", fonts: "OFL.", images: "Unsplash.", icons: "Nenhum.", notes: "" },
    quality: { score: null, reviewer: null, reviewedAt: null, notes: "" },
    changelog: [{ version: "1.0.0", date: "2026-12-06", notes: "Primeira." }],
    ...overrides,
  });
}

const business = { name: "Brasa Smash", city: "Campinas", uf: "SP", segment: "restaurantes", category: "Hamburgueria" };

describe("linguagem de template", () => {
  it("escapa texto e não deixa HTML do conteúdo virar código", () => {
    const html = renderTemplate("<p>{{ copy.title }}</p>", { copy: { title: `<script>alert("x")</script> & 'aspas'` } });
    expect(html).toBe("<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;aspas&#39;</p>");
  });

  it("renderiza condições, else e listas com loop", () => {
    const source = "<!--@if items--><ul><!--@each items as item--><li>{{ loop.index }}:{{ item.name }}<!--@if loop.last-->!<!--@endif--></li><!--@endeach--></ul><!--@else-->vazio<!--@endif-->";
    expect(renderTemplate(source, { items: [{ name: "a" }, { name: "b" }] })).toBe("<ul><li>1:a</li><li>2:b!</li></ul>");
    expect(renderTemplate(source, { items: [] })).toBe("vazio");
  });

  it("aceita caminhos com hífen (vagas de imagem como detail-a)", () => {
    expect(renderTemplate("{{ images.detail-a.src }}", { images: { "detail-a": { src: "assets/detail-a.webp" } } })).toBe("assets/detail-a.webp");
  });

  it("recusa valor desconhecido, vazio sem @if e blocos mal fechados", () => {
    expect(() => renderTemplate("{{ copy.nada }}", { copy: {} })).toThrow(TemplateRenderError);
    expect(() => renderTemplate("{{ instagram.url }}", { instagram: null })).toThrow(/proteja com @if/);
    expect(() => parseTemplate("<!--@if a-->x")).toThrow(/sem fechamento/);
    expect(() => parseTemplate("<!--@endeach-->")).toThrow(/sem @each/);
  });

  it("mantém os marcadores de contato do pós-processamento (maiúsculos) e lista os caminhos usados", () => {
    expect(renderTemplate('<a href="{{WHATSAPP_LINK}}">{{ x }}</a>', { x: "ok" })).toBe('<a href="{{WHATSAPP_LINK}}">ok</a>');
    expect(templatePaths("{{ a.b }}<!--@if c-->{{ d }}<!--@endif-->").sort()).toEqual(["a.b", "c", "d"]);
  });
});

describe("manifesto", () => {
  it("valida um manifesto completo e só libera uso automático aprovado e licenciado", () => {
    const m = manifest();
    expect(automaticallyUsable(m)).toBe(true);
    expect(automaticallyUsable({ ...m, status: "review" })).toBe(false);
    expect(automaticallyUsable({ ...m, license: { ...m.license, category: "D" } })).toBe(false);
  });

  it("recusa hero fora da primeira seção, falta de contato e padrão com WhatsApp sem alternativa", () => {
    const base = manifest();
    expect(() => manifest({ sections: [...base.sections].reverse() })).toThrow();
    expect(() => manifest({ sections: base.sections.filter((section) => section.function !== "contato") })).toThrow();
    expect(() => manifest({ slots: base.slots.map((slot) => (slot.key === "ctaPrimary" ? { ...slot, defaultNoPhone: undefined } : slot)) })).toThrow(/defaultNoPhone/);
  });
});

describe("conteúdo e personalização", () => {
  const m = manifest();
  const content = (over: Partial<V7Content> = {}): V7Content => ({
    business, facts: NO_FACTS, copy: defaultCopy(m, business), palette: m.palettes[0], fonts: m.fonts[0],
    images: { hero: { id: "hero", src: "assets/hero.webp", alt: "Hambúrguer", width: 1280, height: 1600 } }, hasPhone: true, exampleContent: true, ...over,
  });

  it("usa a versão sem telefone dos textos quando não há telefone válido", () => {
    expect(defaultCopy(m, business, true).ctaPrimary).toBe("Pedir no WhatsApp");
    expect(defaultCopy(m, business, false).ctaPrimary).toBe("Ver como chegar");
    expect(defaultCopy(m, business).headline).toBe("Hambúrguer em Campinas");
  });

  it("aceita texto da IA dentro dos limites e descarta o que estoura, tem marcação ou promete WhatsApp sem telefone", () => {
    const written = { headline: "Smash de verdade em Campinas", subheadline: "Chame no WhatsApp e peça.", ctaPrimary: "x".repeat(40), message: "Olá <b>dono</b>" };
    const withPhone = mergeCopy(m, business, written, true);
    expect(withPhone.copy.headline).toBe("Smash de verdade em Campinas");
    expect(withPhone.copy.subheadline).toBe("Chame no WhatsApp e peça.");
    expect(withPhone.replaced.sort()).toEqual(["ctaPrimary", "message"]);
    const noPhone = mergeCopy(m, business, written, false);
    expect(noPhone.copy.subheadline).toBe("Passe aqui.");
    expect(noPhone.replaced).toContain("subheadline");
  });

  it("cardápio de exemplo vem rotulado e sem preço; o confirmado substitui o exemplo", () => {
    const example = renderContext(m, content());
    expect(example.menu.example).toBe(true);
    expect(example.menu.exampleNote).toBe(EXAMPLE_NOTE);
    expect(example.menu.items.every((item) => item.price === "")).toBe(true);
    const facts = confirmedFactsSchema.parse({ menu: [{ name: "Smash duplo", price: "R$ 32,90" }], instagram: "@brasa.smash" });
    const real = renderContext(m, content({ facts }));
    expect(real.menu.example).toBe(false);
    expect(real.menu.items).toEqual([{ name: "Smash duplo", description: "", price: "R$ 32,90" }]);
    expect(real.instagram).toEqual({ handle: "@brasa.smash", url: "https://www.instagram.com/brasa.smash/" });
    expect(confirmedTexts(facts)).toEqual(expect.arrayContaining(["Smash duplo", "R$ 32,90", "@brasa.smash"]));
  });

  it("omite seções cujos dados não existem (sem cardápio de exemplo, sem horários)", () => {
    expect(activeSections(m, content()).map((section) => section.id)).toEqual(["inicio", "cardapio", "contato"]);
    expect(activeSections(m, content({ exampleContent: false })).map((section) => section.id)).toEqual(["inicio", "contato"]);
    const facts = confirmedFactsSchema.parse({ hours: [{ days: "Terça a domingo", time: "18h às 23h" }] });
    expect(activeSections(m, content({ facts })).map((section) => section.id)).toContain("horas");
  });

  it("o pedido de texto à IA traz só os campos do template e os fatos confirmados", () => {
    const prompt = copyPrompt(m, business, NO_FACTS, false, ["mais curto"]);
    expect(prompt).toContain("sem telefone válido");
    expect(prompt).toContain("\"campo\":\"ctaPrimary\"");
    expect(prompt).toContain("1. mais curto");
    expect(copySchema(m).safeParse({ headline: "a", subheadline: "b", ctaPrimary: "c", message: "d" }).success).toBe(true);
    expect(copySchema(m).safeParse({ headline: "a", subheadline: "b", ctaPrimary: "c", message: "d", extra: "x" }).success).toBe(false);
  });
});

describe("seleção de template", () => {
  const a = manifest({ id: "smash-a", name: "A", fit: { priceTiers: ["popular", "medio"], keywords: ["smash"], goodFor: "x", avoidFor: "y" } });
  const b = manifest({ id: "gourmet-b", name: "B", fit: { priceTiers: ["premium"], keywords: ["gourmet"], goodFor: "x", avoidFor: "y" } });
  const draft = manifest({ id: "draft-c", name: "C", status: "draft" });
  const retail = manifest({ id: "barber-d", name: "D", segments: ["barbearia"] });
  const all = [a, b, draft, retail];

  it("reconhece hamburgueria pelo nome e sempre oferece multissegmento por último", () => {
    expect(templateSegmentsFor(business)[0]).toBe("hamburgueria");
    expect(templateSegmentsFor(business).at(-1)).toBe("multissegmento");
    expect(templateSegmentsFor({ name: "Studio Corte", city: "Campinas", uf: "SP", segment: "beleza", category: "Barbearia" })[0]).toBe("barbearia");
  });

  it("é determinística, exclui rascunhos e outros segmentos e explica a escolha", () => {
    const first = selectTemplate(all, business, NO_FACTS, []);
    const second = selectTemplate(all, business, NO_FACTS, []);
    expect(first.chosen?.id).toBe("smash-a");
    expect(second.ranked).toEqual(first.ranked);
    expect(first.ranked.find((item) => item.id === "draft-c")?.excluded).toMatch(/status/);
    expect(first.ranked.find((item) => item.id === "barber-d")?.excluded).toMatch(/barbearia/);
    expect(first.ranked[0].reasons.join(" ")).toMatch(/smash/);
  });

  it("faixa de preço confirmada pesa na escolha", () => {
    const premium = confirmedFactsSchema.parse({ priceTier: "premium" });
    expect(selectTemplate([a, b], { ...business, name: "Casa Nova" }, premium, []).chosen?.id).toBe("gourmet-b");
  });

  it("concorrente na mesma cidade e segmento não recebe o mesmo template", () => {
    const history: TemplateUse[] = [{ templateId: "smash-a", segment: "restaurantes", city: "Campinas", uf: "SP", at: "2026-12-01T10:00:00Z" }];
    const result = selectTemplate([a, b], business, NO_FACTS, history);
    expect(result.chosen?.id).toBe("gourmet-b");
    expect(result.ranked.find((item) => item.id === "smash-a")?.reasons.join(" ")).toMatch(/concorrentes/);
    expect(selectTemplate([a, b], { ...business, city: "Sorocaba" }, NO_FACTS, history).chosen?.id).toBe("smash-a");
  });

  it("escolha manual prevalece com aviso; bloqueio e 'outra direção' excluem", () => {
    const forced = selectTemplate(all, business, NO_FACTS, [], { forced: "draft-c" });
    expect(forced.chosen?.id).toBe("draft-c");
    expect(forced.warnings.join(" ")).toMatch(/administrador escolheu/);
    expect(selectTemplate(all, business, NO_FACTS, [], { blocked: ["smash-a"] }).chosen?.id).toBe("gourmet-b");
    expect(selectTemplate(all, business, NO_FACTS, [], { avoid: ["smash-a"] }).chosen?.id).toBe("gourmet-b");
    const missing = selectTemplate(all, business, NO_FACTS, [], { forced: "nao-existe" });
    expect(missing.chosen?.id).toBe("smash-a");
    expect(missing.warnings.join(" ")).toMatch(/não existe/);
  });

  it("sem template compatível, não escolhe nada (o gerador cai no V6)", () => {
    expect(selectTemplate([retail, draft], business, NO_FACTS, []).chosen).toBeNull();
  });
});
