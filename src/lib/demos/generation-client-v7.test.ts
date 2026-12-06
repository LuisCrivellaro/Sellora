import { beforeAll, expect, it, vi } from "vitest";
import { createLead } from "../data/repository";
import { replaceDatabase } from "../data/store";
import { createEmptyDatabase } from "../data/seed";
import { enqueueDemoGeneration } from "./generation-client";

beforeAll(() => {
  const memory = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value), removeItem: (key: string) => memory.delete(key) } });
});

it("template V7 escolhido em Modelos vira pedido v7: sem modelo-base, texto local sem IA e Instagram do lead como fato", async () => {
  replaceDatabase(createEmptyDatabase());
  const lead = createLead({ name: "Brasa Smash", city: "Campinas", uf: "SP", segment: "restaurantes", source: "manual", website: "", websiteSituation: "sem_site", stage: "novo", priority: "alta", phone: "(19) 99999-0000", email: "", instagram: "https://www.instagram.com/brasasmash/", potentialValue: 590, nextAction: "", nextActionAt: null, notes: "NOTA PRIVADA" });
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (url.endsWith("/generator")) return Response.json({ available: true, connected: true, imageGeneration: true, message: "Conectado" });
    const body = JSON.parse(options!.body as string);
    requests.push(body);
    return Response.json({ job: { id: body.id, status: "failed", recoverable: false, phase: "Geração interrompida", error: "teste", result: null } }, { status: 202 });
  }));
  enqueueDemoGeneration([lead.id], { template: { id: "smash-street", copy: "padrao" }, base: { kind: "arquetipo", id: "grade", label: "Grade", hero: "grade", sections: [] } });
  await expect.poll(() => requests.length).toBe(1);
  const body = requests[0];
  expect(body).toMatchObject({ generator: "v7", textEngine: "local", v7: { templateId: "smash-street", copy: "padrao", exampleContent: true, facts: { instagram: "brasasmash" } } });
  expect(body).not.toHaveProperty("base");
  expect(body.business).not.toHaveProperty("phone");
  expect(JSON.stringify(body)).not.toContain("NOTA PRIVADA");
});
