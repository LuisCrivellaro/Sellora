import { describe, expect, it } from "vitest";
import { siteCostKey } from "../sites/costs";
import type { Client, Project, ProjectSite, Transaction } from "../types";
import { monthLabel, profitabilityReport, profitPeriod, profitTotals } from "./profitability";

const NOW = new Date(2026, 11, 3, 12); // 03/12/2026, meio-dia local

const site = (over: Partial<ProjectSite> = {}): ProjectSite => ({
  domain: "padaria.com.br", provider: "", status: "publicado", renewsOn: null, notes: "",
  costs: [{ id: "host", label: "Hospedagem", category: "hospedagem", amount: 30, recurrence: "mensal", firstDue: "2026-12-10", endsOn: null }],
  updatedAt: "2026-11-01T12:00:00.000Z", ...over,
});
const project = (id: string, over: Partial<Project> = {}): Project => ({
  id, clientId: "c1", proposalId: null, title: `Site ${id}`, siteType: "landing", stage: "desenvolvimento", startDate: "2026-10-01T12:00:00.000Z", dueDate: "2026-12-20T12:00:00.000Z",
  contractValue: 2000, tasks: [], previewUrl: "", publishedUrl: "", publishedAt: null, deliveredAt: null, contractCancelledAt: null, site: null, notes: "",
  createdAt: "2026-10-01T12:00:00.000Z", updatedAt: "2026-10-01T12:00:00.000Z", ...over,
});
let n = 0;
const tx = (over: Partial<Transaction> & Pick<Transaction, "kind" | "amount" | "dueDate">): Transaction => ({
  id: `t${++n}`, clientId: null, projectId: null, description: "", category: "", notes: "", payments: [], cancelled: false, sourceKey: null,
  createdAt: "2026-10-01T12:00:00.000Z", updatedAt: "2026-10-01T12:00:00.000Z", ...over,
});
const pay = (amount: number, date: string) => ({ id: `pay-${++n}`, amount, date, method: "pix" as const, note: "" });
const clients = [{ id: "c1", name: "Padaria Estrela" }, { id: "c2", name: "Oficina Sol" }] as Client[];

function fixture() {
  const a = project("a", { site: site() });
  return {
    clients,
    projects: [a],
    transactions: [
      tx({ kind: "receita", projectId: "a", clientId: "c1", amount: 1000, dueDate: "2026-11-10T12:00:00.000Z", payments: [pay(1000, "2026-11-10T12:00:00.000Z")] }),
      tx({ kind: "receita", projectId: "a", clientId: "c1", amount: 500, dueDate: "2026-12-15T12:00:00.000Z", payments: [pay(200, "2026-12-02T12:00:00.000Z")] }),
      // Despesa do projeto lançada sem cliente: o cliente vem do projeto.
      tx({ kind: "custo", projectId: "a", amount: 300, dueDate: "2026-11-20T12:00:00.000Z", category: "terceiros", payments: [pay(300, "2026-11-21T12:00:00.000Z")] }),
      // Despesa geral, sem projeto nem cliente, ainda não paga.
      tx({ kind: "custo", amount: 100, dueDate: "2026-12-05T12:00:00.000Z", category: "ferramentas" }),
      // Receita cancelada com pagamento: o dinheiro entrou (realizado), mas não é previsto.
      tx({ kind: "receita", projectId: "a", clientId: "c1", amount: 400, dueDate: "2026-10-01T12:00:00.000Z", cancelled: true, payments: [pay(150, "2026-10-01T12:00:00.000Z")] }),
      // Vencimento de dezembro da hospedagem já lançado: não pode contar de novo no estimado.
      tx({ kind: "custo", projectId: "a", clientId: "c1", amount: 30, dueDate: "2026-12-10T12:00:00.000Z", category: "hospedagem", sourceKey: siteCostKey("a", "host", "2026-12") }),
    ],
  };
}

describe("períodos", () => {
  it("calcula os limites no calendário local (fim excluído)", () => {
    expect(profitPeriod("mes", NOW)).toMatchObject({ from: "2026-12-01", to: "2027-01-01", label: "Este mês" });
    expect(profitPeriod("ano", NOW)).toMatchObject({ from: "2026-01-01", to: "2027-01-01" });
    expect(profitPeriod("ano_passado", NOW)).toMatchObject({ from: "2025-01-01", to: "2026-01-01" });
    expect(profitPeriod("proximos_12m", NOW)).toMatchObject({ from: "2026-12-03", to: "2027-12-03" });
    expect(profitPeriod("tudo", NOW)).toMatchObject({ from: null, to: null });
    expect(monthLabel("2026-03")).toBe("mar/2026");
  });

  it("só calcula margem quando há receita", () => {
    expect(profitTotals(1000, 250)).toEqual({ revenue: 1000, costs: 250, profit: 750, margin: 75 });
    expect(profitTotals(0, 100)).toEqual({ revenue: 0, costs: 100, profit: -100, margin: null });
  });
});

describe("realizado × previsto × estimado", () => {
  it("separa dinheiro movido, lançado e ainda não lançado no ano", () => {
    const r = profitabilityReport(fixture(), "ano", NOW);
    expect(r.totals.real).toEqual({ revenue: 1350, costs: 300, profit: 1050, margin: 77.78 });
    expect(r.totals.planned).toEqual({ revenue: 1500, costs: 430, profit: 1070, margin: 71.33 });
    // Saldo do contrato: 2000 − 1500 lançados (a cancelada não abate) = 500, esperado no prazo (20/12).
    expect(r.totals.estimated).toEqual({ revenue: 2000, costs: 430, profit: 1570, margin: 78.5 });
    expect(r.estimateParts).toEqual({ contractBacklog: 500, siteCosts: 0 });
    expect(r.hasData).toBe(true);
  });

  it("projeta custos de site não lançados e ignora o que já foi pago antes do período", () => {
    const r = profitabilityReport(fixture(), "proximos_12m", NOW);
    expect(r.totals.real).toEqual({ revenue: 0, costs: 0, profit: 0, margin: null });
    expect(r.totals.planned).toMatchObject({ revenue: 500, costs: 130 });
    // Hospedagem de jan a nov/2027 (11 × 30); dezembro/2026 já lançado.
    expect(r.estimateParts).toEqual({ contractBacklog: 500, siteCosts: 330 });
    expect(r.totals.estimated).toMatchObject({ revenue: 1000, costs: 460, profit: 540 });
  });

  it("período sem fim projeta 12 meses de custos e período passado não ganha estimativa futura", () => {
    expect(profitabilityReport(fixture(), "tudo", NOW).estimateParts).toEqual({ contractBacklog: 500, siteCosts: 330 });
    const past = profitabilityReport(fixture(), "ano_passado", NOW);
    expect(past.hasData).toBe(false);
    expect(past.byMonth).toHaveLength(12);
    expect(past.byMonth.every((m) => m.real.revenue === 0 && m.estimated.costs === 0)).toBe(true);
  });

  it("contrato cancelado não tem saldo a receber e site encerrado não gera custos", () => {
    const db = fixture();
    db.projects = [project("a", { contractCancelledAt: "2026-11-30T12:00:00.000Z", site: site({ status: "encerrado" }) })];
    const r = profitabilityReport(db, "proximos_12m", NOW);
    expect(r.estimateParts).toEqual({ contractBacklog: 0, siteCosts: 0 });
    expect(r.byProject[0].detail).toContain("contrato cancelado");
  });

  it("prazo vencido sem lançamento conta como esperado hoje", () => {
    const db = { clients, projects: [project("b", { clientId: "c2", contractValue: 800, dueDate: "2026-11-01T12:00:00.000Z" })], transactions: [] };
    expect(profitabilityReport(db, "mes", NOW).estimateParts.contractBacklog).toBe(800);
    expect(profitabilityReport(db, "ano_passado", NOW).estimateParts.contractBacklog).toBe(0);
  });
});

describe("por projeto, cliente e mês", () => {
  it("agrupa sem ratear despesas gerais e fecha com o total", () => {
    const r = profitabilityReport(fixture(), "ano", NOW);
    expect(r.byProject.map((x) => x.label)).toEqual(["Site a", "Sem projeto"]);
    expect(r.byProject[0]).toMatchObject({ projectId: "a", detail: "Padaria Estrela", planned: { revenue: 1500, costs: 330, profit: 1170 } });
    expect(r.byProject[1]).toMatchObject({ projectId: null, planned: { revenue: 0, costs: 100, margin: null } });
    expect(r.byClient.map((x) => [x.label, x.detail])).toEqual([["Padaria Estrela", "1 projeto"], ["Sem cliente", "Lançamentos gerais, sem rateio"]]);
    for (const basis of ["real", "planned", "estimated"] as const) {
      for (const rows of [r.byProject, r.byClient, r.byMonth]) {
        expect(Math.round(rows.reduce((s, x) => s + x[basis].profit, 0) * 100) / 100).toBe(r.totals[basis].profit);
      }
    }
  });

  it("lista todos os meses do período, inclusive os vazios", () => {
    const r = profitabilityReport(fixture(), "ano", NOW);
    expect(r.byMonth.map((m) => m.label)).toEqual(["jan/2026", "fev/2026", "mar/2026", "abr/2026", "mai/2026", "jun/2026", "jul/2026", "ago/2026", "set/2026", "out/2026", "nov/2026", "dez/2026"]);
    const byKey = Object.fromEntries(r.byMonth.map((m) => [m.key, m]));
    expect(byKey["2026-10"].real).toMatchObject({ revenue: 150, costs: 0 });
    expect(byKey["2026-11"].real).toMatchObject({ revenue: 1000, costs: 300, profit: 700, margin: 70 });
    expect(byKey["2026-12"].estimated).toMatchObject({ revenue: 1000, costs: 130 });
    expect(byKey["2026-03"].planned).toEqual({ revenue: 0, costs: 0, profit: 0, margin: null });
  });
});
