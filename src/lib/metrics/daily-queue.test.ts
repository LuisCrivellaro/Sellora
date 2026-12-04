import { describe, expect, it } from "vitest";
import { createSeed } from "../data/seed";
import type { Activity, Lead } from "../types";
import { dailyQueue, prospectSignal, segmentConversion, stalledLeads } from "./daily-queue";

const NOW = new Date("2026-12-03T12:00:00");
const iso = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString();

function lead(over: Partial<Lead> & { id: string }): Lead {
  return {
    name: over.id, city: "Campinas", uf: "SP", segment: "restaurantes", source: "manual", website: null, websiteSituation: "desatualizado", stage: "novo", priority: "media",
    phone: "", email: "", instagram: "", potentialValue: 590, lastContactAt: null, nextAction: "", nextActionAt: null, notes: "", clientId: null, lostReason: "",
    createdAt: iso(30), updatedAt: iso(30), demo: null, ...over,
  } as Lead;
}
const activity = (over: Partial<Activity> & { leadId: string }): Activity => ({ id: crypto.randomUUID(), clientId: null, projectId: null, type: "nota", description: "", dueAt: null, completedAt: null, createdAt: iso(10), ...over });

describe("score da prospecção guardado no CRM", () => {
  it("lê das notas ou da atividade de importação", () => {
    expect(prospectSignal(lead({ id: "a", notes: "Prospecção IA · 01/12/2026 · HOT · score 82/100 · confiança alta\nOutra linha" }), [])).toEqual({ classification: "HOT", score: 82 });
    expect(prospectSignal(lead({ id: "b" }), [activity({ leadId: "b", description: "Importado da Prospecção IA: WARM · 61/100 · sem site" })])).toEqual({ classification: "WARM", score: 61 });
    expect(prospectSignal(lead({ id: "c", notes: "Cliente pediu orçamento de 82/100 reais" }), [])).toBeNull();
  });
});

describe("fila do dia", () => {
  it("ordena por pontos com motivo explícito e ignora ganhos e perdidos", () => {
    const leads = [
      lead({ id: "frio", stage: "novo", priority: "baixa" }),
      lead({ id: "quente", stage: "negociacao", lastContactAt: iso(9), notes: "Prospecção IA · 01/12/2026 · HOT · score 90/100" }),
      lead({ id: "ganho", stage: "ganho" }),
      lead({ id: "perdido", stage: "perdido" }),
    ];
    const queue = dailyQueue({ leads, activities: [] }, NOW);
    expect(queue.map((q) => q.lead.id)).toEqual(["quente", "frio"]);
    const top = queue[0];
    expect(top.parts).toEqual(expect.arrayContaining([
      { label: "Prospecção HOT · 90/100", points: 23 },
      { label: "Etapa: Negociação", points: 22 },
      { label: "9 dias sem contato", points: 18 },
    ]));
    expect(top.points).toBe(top.parts.reduce((s, p) => s + p.points, 0));
    expect(top.action).toBe("Retomar a proposta");
  });

  it("auditoria fraca, demo aprovada e ação vencida sobem o lead; ação futura desce", () => {
    const base = { stage: "qualificado" as const, priority: "media" as const };
    const leads = [lead({ id: "agendado", ...base, nextAction: "Ligar", nextActionAt: iso(-5) }), lead({ id: "auditado", ...base }), lead({ id: "vencido", ...base, nextAction: "Mandar proposta", nextActionAt: iso(2) })];
    const queue = dailyQueue({ leads, activities: [] }, NOW, new Map([["auditado", { overall: 40, createdAt: iso(1) }]]));
    const byId = Object.fromEntries(queue.map((q) => [q.lead.id, q]));
    expect(byId.auditado.parts).toContainEqual({ label: "Site atual com nota 40/100 na auditoria", points: 12 });
    expect(byId.vencido.parts).toContainEqual({ label: "Próxima ação vencida há 2 dias", points: 14 });
    expect(byId.vencido.action).toBe("Mandar proposta");
    expect(byId.agendado.parts).toContainEqual({ label: "Próxima ação agendada para daqui a 5 dias", points: -15 });
    expect(queue.at(-1)?.lead.id).toBe("agendado");
  });

  it("sem dados de prospecção usa a prioridade e diz isso", () => {
    const [item] = dailyQueue({ leads: [lead({ id: "x", priority: "alta", websiteSituation: "sem_site" })], activities: [] }, NOW);
    expect(item.parts.map((p) => p.label)).toEqual(expect.arrayContaining(["Prioridade alta (sem score da prospecção)", "Sem site próprio", "Ainda sem primeiro contato"]));
    expect(item.action).toBe("Fazer o primeiro contato");
  });
});

describe("leads parados", () => {
  it("conta a última movimentação (contato ou atividade) e ignora fechados", () => {
    const leads = [lead({ id: "parado", stage: "contatado", lastContactAt: iso(20) }), lead({ id: "mexeu", stage: "contatado", lastContactAt: iso(20) }), lead({ id: "ganho", stage: "ganho", createdAt: iso(90) })];
    const stalled = stalledLeads({ leads, activities: [activity({ leadId: "mexeu", createdAt: iso(2) })] }, NOW);
    expect(stalled.map((s) => [s.lead.id, s.days])).toEqual([["parado", 20]]);
  });
});

describe("conversão por segmento", () => {
  it("só mostra taxa com amostra mínima de leads decididos e informa n", () => {
    const many = [
      ...Array.from({ length: 3 }, (_, i) => lead({ id: `g${i}`, segment: "saude", stage: "ganho" })),
      ...Array.from({ length: 3 }, (_, i) => lead({ id: `p${i}`, segment: "saude", stage: "perdido" })),
      lead({ id: "aberto", segment: "saude", stage: "proposta" }),
      lead({ id: "b1", segment: "beleza", stage: "ganho" }),
      lead({ id: "b2", segment: "beleza", stage: "novo" }),
    ];
    const rows = segmentConversion(many);
    expect(rows.find((r) => r.segment === "saude")).toMatchObject({ won: 3, lost: 3, decided: 6, open: 1, rate: 50 });
    expect(rows.find((r) => r.segment === "beleza")).toMatchObject({ won: 1, decided: 1, open: 1, rate: null });
    expect(rows.some((r) => r.segment === "comercio")).toBe(false);
  });

  it("roda sobre a base de demonstração sem erro e com motivos em todos os itens", () => {
    const db = createSeed(NOW);
    const queue = dailyQueue(db, NOW);
    expect(queue.length).toBeGreaterThan(0);
    expect(queue.every((q) => q.parts.length > 0 && q.action)).toBe(true);
    expect(segmentConversion(db.leads).every((r) => r.rate === null || r.decided >= 5)).toBe(true);
  });
});
