import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";

/** Servidor de geração no fluxo V7, com o motor simulado (nenhuma chamada a Claude ou Codex). */
const scope = vi.hoisted(() => ({ id: "" }));
const v7 = vi.hoisted(() => ({ generateV7: vi.fn() }));
const v6 = vi.hoisted(() => ({ generateV6: vi.fn() }));
vi.mock("./codex-server", () => ({ demoDataRoot: () => `${process.cwd()}/test-results/generator-v7-server/${scope.id}`, LocalCodex: { connect: vi.fn() } }));
vi.mock("./claude-server", () => ({ ClaudeWriter: { create: vi.fn() } }));
vi.mock("./v7/generator", () => ({ generateV7: v7.generateV7 }));
vi.mock("./v6/generator", async (original) => ({ ...(await original<typeof import("./v6/generator")>()), generateV6: v6.generateV6 }));

import { V6GenerationError } from "./v6/generator";
import { generationRequestSchema, getDemoGenerationJob, startDemoGeneration } from "./generation-server";

const site = {
  id: randomUUID(), generator: "v6", title: "Brasa", createdAt: new Date().toISOString(),
  files: [{ path: "index.html", size: 1, sha256: "a".repeat(64) }, { path: "styles.css", size: 1, sha256: "b".repeat(64) }], images: [], preview: false,
  summary: { headline: "Brasa", texts: [], fonts: ["Anton", "Archivo"], palette: ["#111111"], sections: ["inicio"], hero: "[tipografico] x", signature: "s" },
  qa: { status: "needs_review", browser: "executed", rounds: 0, issues: [], fixable: [] },
  template: { engine: "v7", id: "smash-street", version: "1.0.0", name: "Smash Street", palette: "brasa", fonts: "anton", copy: "padrao", forced: true },
};
const result = { site, message: "Olá! Demonstração não oficial.", estimatedUsd: 0, imageEngine: "codex", template: { id: "smash-street", name: "Smash Street", version: "1.0.0" }, selection: { ranked: [], warnings: [], segments: ["hamburgueria"] } };
const request = (v7Options: Record<string, unknown> = { templateId: "smash-street" }) => ({ id: randomUUID(), business: { name: "Brasa Smash", city: "Campinas", uf: "SP", segment: "restaurantes" as const }, history: [], textProvider: "claude" as const, imageProvider: "codex" as const, generator: "v7" as const, phone: "", v7: v7Options }) as unknown as Parameters<typeof startDemoGeneration>[0];
const settle = async (id: string) => { for (let i = 0; i < 100; i += 1) { const job = await getDemoGenerationJob(id); if (job && job.status !== "running") return job; await new Promise((r) => setTimeout(r, 10)); } throw new Error("job não terminou"); };

beforeEach(() => { scope.id = randomUUID(); vi.clearAllMocks(); });

it("pedido v7 vai ao motor V7 (não ao V6) com o template, o modo de texto e o motor local", async () => {
  v7.generateV7.mockResolvedValue(result);
  const req = request({ templateId: "smash-street", copy: "padrao", facts: { instagram: "brasasmash" } });
  await startDemoGeneration(req);
  const done = await settle(req.id);
  expect(v6.generateV6).not.toHaveBeenCalled();
  expect(v7.generateV7).toHaveBeenCalledTimes(1);
  expect(v7.generateV7.mock.calls[0][1]).toMatchObject({ templateId: "smash-street", copy: "padrao", exampleContent: true, facts: { instagram: "brasasmash" }, text: { engine: "local" } });
  expect(done).toMatchObject({ status: "completed", phase: "Demo V7 pronta (Smash Street), com pendências para revisão", result: { textProvider: "claude", site: { template: { id: "smash-street" } } } });
});

it("falha recuperável do V7 retoma com o mesmo id; definitiva não", async () => {
  v7.generateV7.mockRejectedValueOnce(new V6GenerationError("Codex indisponível.", true));
  const req = request();
  await startDemoGeneration(req);
  expect(await settle(req.id)).toMatchObject({ status: "failed", recoverable: true });
  v7.generateV7.mockResolvedValueOnce(result);
  await startDemoGeneration(req);
  expect(await settle(req.id)).toMatchObject({ status: "completed" });
  expect(v7.generateV7.mock.calls[1][0]).toBe(req.id);

  v7.generateV7.mockRejectedValueOnce(new V6GenerationError("Nenhum template aprovado serve para este negócio.", false));
  const other = request({});
  await startDemoGeneration(other);
  expect(await settle(other.id)).toMatchObject({ status: "failed", recoverable: false, error: expect.stringMatching(/Nenhum template aprovado/) });
});

it("opções v7 são validadas: id de template, orçamento de imagens e campos desconhecidos", () => {
  expect(generationRequestSchema.safeParse(request({ templateId: "../x" })).success).toBe(false);
  expect(generationRequestSchema.safeParse(request({ imageBudget: 13 })).success).toBe(false);
  expect(generationRequestSchema.safeParse(request({ script: "x" })).success).toBe(false);
  expect(generationRequestSchema.safeParse(request({ templateId: "artesanal", imageBudget: 0, copy: "ia" })).success).toBe(true);
});
