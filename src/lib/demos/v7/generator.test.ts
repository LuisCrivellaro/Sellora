import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";

/**
 * Motor V7 de ponta a ponta com Codex, Claude e navegador simulados (nenhuma geração real, nenhum gasto).
 * A biblioteca de templates é a real, lida do disco.
 */
const writer = vi.hoisted(() => ({ structured: vi.fn(), estimatedUsd: 0 }));
const codex = vi.hoisted(() => ({ status: vi.fn(), startThread: vi.fn(), imageBuffer: vi.fn(), close: vi.fn(), suspendTimeout: vi.fn(), restartTimeout: vi.fn() }));
const qa = vi.hoisted(() => ({ browserQa: vi.fn() }));
const scope = vi.hoisted(() => ({ dir: "" }));
vi.mock("../claude-server", () => ({ ClaudeWriter: { forDemos: vi.fn(async () => writer) } }));
vi.mock("../codex-server", () => ({ demoDataRoot: () => scope.dir, LocalCodex: { connect: vi.fn(async () => codex) } }));
vi.mock("../v6/qa-browser", async (original) => ({ ...(await original<typeof import("../v6/qa-browser")>()), browserQa: qa.browserQa }));

import { LocalCodex } from "../codex-server";
import { readSiteFile, readSiteMeta } from "../v6/store";
import { siteRefSchema } from "../v6/schema";
import { V6GenerationError } from "../v6/generator";
import { confirmedFactsSchema } from "./content";
import { generateV7 } from "./generator";

const root = path.resolve(__dirname, "../../../..");
const shot = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
const business = { name: "Brasa Smash", city: "Campinas", uf: "SP", segment: "restaurantes", category: "Hamburgueria" };
const base = { business, phone: "(19) 99999-0000", history: [], root };
async function realPng(width = 1024, height = 1280) {
  const { default: sharp } = await import("sharp");
  return sharp({ create: { width, height, channels: 3, background: "#7a4a2a" } }).png().toBuffer();
}

beforeEach(async () => {
  scope.dir = path.join(process.cwd(), "test-results", "v7-generator", randomUUID());
  vi.clearAllMocks();
  codex.status.mockResolvedValue({ available: true, connected: true });
  codex.startThread.mockResolvedValue("thread");
  codex.imageBuffer.mockResolvedValue({ buffer: await realPng(), width: 1024, height: 1280 });
  qa.browserQa.mockResolvedValue({ executed: true, fixable: [], blocking: [], warnings: [], shots: { "shot-1440.png": shot, "shot-390.png": shot }, viewports: [1440, 1280, 1024, 768, 390, 360], checks: ["foco do teclado (Tab)"] });
});

it("template escolhido pelo administrador, textos padrão sem IA, Codex só até o orçamento e amostras licenciadas no resto", async () => {
  const phases: string[] = [];
  const result = await generateV7(randomUUID(), { ...base, templateId: "smash-street", imageBudget: 2 }, { phase: (p) => phases.push(p) });

  expect(writer.structured).not.toHaveBeenCalled();
  expect(codex.imageBuffer).toHaveBeenCalledTimes(2);
  expect(siteRefSchema.parse(result.site)).toBeTruthy();
  expect(result.site.generator).toBe("v6");
  expect(result.site.template).toMatchObject({ engine: "v7", id: "smash-street", copy: "padrao", forced: true });
  const sources = result.site.images.map((image) => image.source);
  expect(sources.filter((source) => source === "codex")).toHaveLength(2);
  expect(sources.filter((source) => source === "sample").length).toBeGreaterThan(0);
  expect(result.site.images[0]).toMatchObject({ id: "hero", source: "codex" });
  // Status "review": a demo nunca sai como aprovada automaticamente.
  expect(result.site.qa.status).toBe("needs_review");
  expect((result.site.qa.review ?? []).join(" ")).toMatch(/status "review"/);
  expect((result.site.qa.review ?? []).join(" ")).toMatch(/amostras licenciadas/);
  expect(result.message).toContain("Brasa Smash");

  const html = (await readSiteFile(result.site.id, "index.html"))!.toString("utf8");
  expect(html).toContain("Brasa Smash");
  expect(html).toContain("https://wa.me/5519999990000");
  expect(html).toContain("Exemplo para a demonstração");
  expect(html).toContain('<script src="script.js" defer></script>');
  const site = JSON.parse((await readSiteMeta(result.site.id, "site.json"))!.toString("utf8"));
  expect(site).toMatchObject({ generator: "v7", templateId: "smash-street", segment: "restaurantes" });
  const diagnostics = JSON.parse((await readSiteMeta(result.site.id, "diagnostics.json"))!.toString("utf8"));
  expect(diagnostics.text).toMatchObject({ mode: "padrao", calls: 0 });
  expect(phases.some((phase) => phase.includes("Smash Street"))).toBe(true);
});

it("orçamento 0 não abre o Codex; sem telefone, nenhuma promessa de WhatsApp; fatos confirmados entram literalmente", async () => {
  const facts = confirmedFactsSchema.parse({ menu: [{ name: "Smash duplo", price: "R$ 32,90" }], hours: [{ days: "Terça a domingo", time: "18h às 23h" }], address: "Rua Exemplo, 10, Campinas, SP" });
  const result = await generateV7(randomUUID(), { ...base, phone: "", templateId: "american-retro", imageBudget: 0, facts }, { phase: () => {} });
  expect(LocalCodex.connect).not.toHaveBeenCalled();
  expect(result.site.images.every((image) => image.source === "sample")).toBe(true);
  const html = (await readSiteFile(result.site.id, "index.html"))!.toString("utf8");
  expect(html).not.toMatch(/wa\.me|WhatsApp/);
  expect(html).toContain("R$ 32,90");
  expect(html).toContain("Terça a domingo: 18h às 23h");
  expect(html).not.toContain("Exemplo para a demonstração");
  expect(result.site.qa.fixable).toEqual([]);
});

it("modo de texto com IA: uma chamada, campos inválidos voltam ao padrão e o motivo fica registrado", async () => {
  writer.structured.mockResolvedValueOnce({ headline: "Chapa quente no Cambuí", subheadline: "Chame no WhatsApp e peça já.", message: "Olá! Montei uma demonstração não oficial para a Brasa Smash. Nada foi publicado. Posso te mandar?" });
  const result = await generateV7(randomUUID(), { ...base, phone: "", templateId: "smash-street", imageBudget: 0, copy: "ia" }, { phase: () => {} });
  expect(writer.structured).toHaveBeenCalledTimes(1);
  expect(writer.structured.mock.calls[0][0]).toContain("sem telefone válido");
  const html = (await readSiteFile(result.site.id, "index.html"))!.toString("utf8");
  expect(html).toContain("Chapa quente no Cambuí");
  expect(html).not.toContain("Chame no WhatsApp");
  expect((result.site.qa.review ?? []).join(" ")).toMatch(/voltaram ao texto padrão.*subheadline/);
});

it("sem template aprovado para o segmento e sem escolha manual, para com motivo claro e não grava nada", async () => {
  const error = await generateV7(randomUUID(), { ...base, imageBudget: 0 }, { phase: () => {} }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(V6GenerationError);
  expect((error as V6GenerationError).recoverable).toBe(false);
  expect((error as Error).message).toMatch(/Nenhum template aprovado/);
  expect(await readFile(path.join(scope.dir, "sites"), "utf8").catch((e: NodeJS.ErrnoException) => e.code)).toBe("ENOENT");
});

it("com um template aprovado pelo dono, a seleção é automática e o motivo da escolha fica registrado", async () => {
  const { decideTemplate } = await import("./decisions");
  await decideTemplate("modern-minimal", "approved", "", root);
  const result = await generateV7(randomUUID(), { ...base, imageBudget: 0 }, { phase: () => {} });
  expect(result.template.id).toBe("modern-minimal");
  expect(result.site.template).toMatchObject({ id: "modern-minimal", forced: false });
  expect(result.selection.ranked[0]).toMatchObject({ id: "modern-minimal", excluded: null });
  expect((result.site.qa.review ?? []).join(" ")).not.toMatch(/status "review"/);
});
