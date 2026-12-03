import { beforeAll, expect, it, vi } from "vitest";
import { createLead } from "../data/repository";
import { replaceDatabase } from "../data/store";
import { createEmptyDatabase } from "../data/seed";
import { confirmCloudGenerations, enqueueDemoGeneration, generateLocallyInstead, refreshDemoGenerator } from "./generation-client";

/** Fila do cliente com a nuvem escolhida (Fase 1F): nada vai ao servidor sem a confirmação de custo de cada geração. */
const cloud = {
  preferences: { textEngine: "cloud", cloudModel: "claude-sonnet-5-5", monthlyCapUsd: 10, perGenerationCapUsd: 2 },
  keyConfigured: true, ready: true, blockers: [], monthSpentUsd: 0, monthRemainingUsd: 10,
  estimate: { kind: "none", usd: null, samples: 0, note: "" }, worstCasePerAttemptUsd: 5, pricesCheckedAt: "2026-11-03",
};
const memory = new Map<string, string>();
const queue = () => JSON.parse(memory.get("sellora-demo-generator-v1") ?? "[]") as Array<Record<string, unknown>>;

beforeAll(() => {
  vi.stubGlobal("window", { localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) } });
});

it("item da nuvem espera confirmação; confirmado, o pedido leva o teto; a falha pede nova confirmação; local segue sem confirmação", async () => {
  replaceDatabase(createEmptyDatabase());
  const input = { city: "Campinas", uf: "SP", segment: "beleza" as const, source: "manual" as const, website: "", websiteSituation: "sem_site" as const, stage: "novo" as const, priority: "alta" as const, phone: "", email: "", instagram: "", potentialValue: 590, nextAction: "", nextActionAt: null, notes: "" };
  const a = createLead({ ...input, name: "Studio Aurora" });
  const posts: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (url.endsWith("/generator")) return Response.json({ available: true, connected: true, imageGeneration: true, message: "ok", claude: { available: true, message: "ok" }, cloud });
    if (options?.method === "POST") {
      const body = JSON.parse(options.body as string);
      posts.push(body);
      return Response.json({ job: { id: body.id, status: "failed", recoverable: true, phase: "Interrompida", error: "Teto atingido.", result: null } }, { status: 202 });
    }
    return Response.json({ job: null });
  }));
  enqueueDemoGeneration([], { start: false }); // carrega a fila e o status
  await refreshDemoGenerator();
  enqueueDemoGeneration([a.id]);
  expect(queue()[0]).toMatchObject({ leadId: a.id, status: "paused", awaitingCost: true, textEngine: "cloud" });
  await new Promise((r) => setTimeout(r, 50));
  expect(posts).toHaveLength(0);

  const id = queue()[0].id as string;
  confirmCloudGenerations([id]);
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({ textEngine: "cloud", cloud: { model: "claude-sonnet-5-5", maxUsd: 2 } });
  await expect.poll(() => queue()[0].status).toBe("failed");
  expect(queue()[0].cloud).toBeUndefined();

  enqueueDemoGeneration([a.id]);
  expect(queue().find((item) => item.leadId === a.id)).toMatchObject({ id, status: "paused", awaitingCost: true });
  generateLocallyInstead([id]);
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toMatchObject({ id, textEngine: "local" });
  expect(posts[1]).not.toHaveProperty("cloud");
});
