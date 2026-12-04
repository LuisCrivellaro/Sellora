import { describe, expect, it } from "vitest";
import type { Lead } from "../types";
import { generationRequestSchema } from "./generation-server";
import { filterModels, findModel, libraryModels } from "./library";
import { baseSection, demoBaseSchema } from "./v6/base";

const identity = { v: 1, hero: "moldura", imageAspect: "3:4", displayFont: "Fraunces", displayCategory: "serifa", bodyFont: "Inter", tone: "claro", background: "#f4efe6", accent: "#9b3d2e", sections: ["hero", "apresentacao", "oferta", "espaco", "contato", "rodape", "invalida"], pages: 1, motion: "moderado", photo: [], headline: "Massa fresca", ctas: [] };

function lead(id: string, demo: Record<string, unknown> | null, segment = "restaurantes"): Lead {
  return {
    id, name: `Lead ${id}`, segment, stage: "qualificado",
    demo: demo && {
      id: `demo-${id}`, version: 6, status: "approved", approvedAt: "2026-12-01T10:00:00.000Z",
      business: { name: `Cantina ${id}`, city: "Campinas", uf: "SP", segment, phone: "" },
      site: { id: `site-${id}`, generator: "v6", title: `Conceito ${id}`, preview: true, summary: { headline: "Massa fresca", hero: "[moldura] arco", signature: "arco com foto", identity } },
      ...demo,
    },
  } as unknown as Lead;
}

describe("biblioteca de modelos", () => {
  const leads = [
    lead("a", {}),
    lead("b", { approvedAt: "2026-12-02T10:00:00.000Z", site: { id: "site-b", generator: "v6", title: "Oficina índice", preview: false, summary: { headline: "Revisão", hero: "[indice] lista de serviços", signature: "", identity: undefined } } }, "servicos"),
    lead("pendente", { status: "pending" }),
    lead("v5", { version: 5 }),
    lead("sem", null),
  ];
  const models = libraryModels(leads);

  it("8 arquétipos e só demos V6 aprovadas, mais recentes primeiro", () => {
    expect(models.filter((m) => m.kind === "arquetipo")).toHaveLength(8);
    const demos = models.filter((m) => m.kind === "demo");
    expect(demos.map((m) => m.key)).toEqual(["demo:site-b", "demo:site-a"]);
    const a = demos[1];
    expect(a).toMatchObject({ hero: "moldura", segment: "restaurantes", preview: "/api/demos/sites/site-a/preview", siteUrl: "/sites/site-a/index.html" });
    expect(a.base).toEqual({ kind: "demo", id: "site-a", label: "Conceito a", hero: "moldura", sections: ["hero", "apresentacao", "oferta", "espaco", "contato", "rodape"] });
    expect(a.tags).toEqual(expect.arrayContaining(["moldura", "fundo claro", "serifa", "apresentação"]));
    // Demo antiga sem identidade: arquétipo lido do resumo, sem prévia.
    expect(demos[0]).toMatchObject({ hero: "indice", preview: null, base: { sections: [] } });
  });

  it("busca sem acento, tipo, arquétipo; segmento filtra só demos", () => {
    expect(filterModels(models, { query: "indice servicos" }).map((m) => m.key)).toEqual(["demo:site-b", "arquetipo:indice"]);
    expect(filterModels(models, { kind: "demo", segment: "servicos" }).map((m) => m.key)).toEqual(["demo:site-b"]);
    expect(filterModels(models, { segment: "beleza" }).every((m) => m.kind === "arquetipo")).toBe(true);
    expect(filterModels(models, { hero: "moldura" }).map((m) => m.key)).toEqual(["demo:site-a", "arquetipo:moldura"]);
    expect(findModel(models, "arquetipo:grade")?.base).toEqual({ kind: "arquetipo", id: "grade", label: "Grade editorial", hero: "grade", sections: [] });
    expect(findModel(models, "demo:nao-existe")).toBeNull();
  });
});

describe("base no gerador", () => {
  const base = { kind: "demo" as const, id: "site-a", label: "Conceito a", hero: "moldura" as const, sections: ["hero" as const, "oferta" as const, "contato" as const] };

  it("o briefing recebe só a estrutura e a ordem de manter a identidade nova e a originalidade", () => {
    const text = baseSection(base);
    expect(text).toContain("arquétipo de hero `moldura`");
    expect(text).toContain("hero → oferta → contato");
    expect(text).toContain("identidade precisa ser nova");
    expect(text).toContain("originalidade continuam valendo e têm prioridade");
    expect(baseSection(null)).toBe("");
  });

  it("o pedido ao servidor aceita a base validada e recusa campos extras ou arquétipo inválido", () => {
    const request = { id: crypto.randomUUID(), business: { name: "Cantina", city: "Campinas", uf: "SP", segment: "restaurantes" }, history: [], base };
    expect(generationRequestSchema.parse(request).base).toEqual(base);
    expect(generationRequestSchema.safeParse({ ...request, base: { ...base, hero: "carrossel" } }).success).toBe(false);
    expect(generationRequestSchema.safeParse({ ...request, base: { ...base, palette: ["#fff"] } }).success).toBe(false);
    expect(demoBaseSchema.parse({ kind: "arquetipo", id: "grade", label: "Grade", hero: "grade" }).sections).toEqual([]);
  });
});
