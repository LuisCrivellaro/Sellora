import { describe, expect, it } from "vitest";
import type { ProjectSite, SiteCost } from "../types";
import { addCalendarMonths, costOccurrences, daysToRenewal, isCalendarDate, parseSiteCostKey, pendingSiteCosts, siteCostKey, siteMonthlyCost } from "./costs";

const cost = (over: Partial<SiteCost> = {}): SiteCost => ({
  id: "c1", label: "Hospedagem", category: "hospedagem", amount: 29.9, recurrence: "mensal", firstDue: "2027-01-10", endsOn: null, ...over,
});
const site = (over: Partial<ProjectSite> = {}): ProjectSite => ({
  domain: "padariaestrela.com.br", provider: "Provedor", status: "publicado", renewsOn: null, notes: "", costs: [cost()], updatedAt: "2027-01-01T12:00:00.000Z", ...over,
});
const project = (s: ProjectSite | null = site()) => ({ id: "p1", title: "Site Padaria Estrela", site: s });
/** Meio-dia local: a data de calendário não muda com o fuso de quem roda o teste. */
const at = (date: string) => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d, 12); };

describe("datas de calendário", () => {
  it("valida datas reais e soma meses sem pular o fim do mês", () => {
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2027-02-29")).toBe(false);
    expect(isCalendarDate("2027-13-01")).toBe(false);
    expect(isCalendarDate("10/01/2027")).toBe(false);
    expect(addCalendarMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addCalendarMonths("2027-01-31", 13)).toBe("2028-02-29");
    expect(addCalendarMonths("2027-12-15", 1)).toBe("2028-01-15");
  });
});

describe("vencimentos de um custo", () => {
  it("mensal, anual e único respeitam o último vencimento", () => {
    expect(costOccurrences(cost(), "2027-04-09")).toEqual(["2027-01-10", "2027-02-10", "2027-03-10"]);
    expect(costOccurrences(cost({ endsOn: "2027-02-10" }), "2027-12-31")).toEqual(["2027-01-10", "2027-02-10"]);
    expect(costOccurrences(cost({ recurrence: "anual" }), "2029-01-10")).toEqual(["2027-01-10", "2028-01-10", "2029-01-10"]);
    expect(costOccurrences(cost({ recurrence: "unico" }), "2030-01-01")).toEqual(["2027-01-10"]);
    expect(costOccurrences(cost(), "2027-01-09")).toEqual([]);
  });
});

describe("custos pendentes do site", () => {
  it("lista o que vence até hoje + 30 dias, com descrição pelo domínio e período", () => {
    const pending = pendingSiteCosts(project(), [], at("2027-02-15"));
    expect(pending.map((p) => p.due)).toEqual(["2027-01-10", "2027-02-10", "2027-03-10"]);
    expect(pending[0]).toMatchObject({ key: "site:p1:c1:2027-01", amount: 29.9, category: "hospedagem", description: "Hospedagem · padariaestrela.com.br · 01/2027" });
  });

  it("lançado ou cancelado não volta; mudar o dia do vencimento não duplica o mês", () => {
    const taken = [{ sourceKey: "site:p1:c1:2027-01" }, { sourceKey: "site:p1:c1:2027-02" }, { sourceKey: null }];
    expect(pendingSiteCosts(project(), taken, at("2027-02-15")).map((p) => p.key)).toEqual(["site:p1:c1:2027-03"]);
    const moved = project(site({ costs: [cost({ firstDue: "2027-01-25" })] }));
    expect(pendingSiteCosts(moved, taken, at("2027-02-28")).map((p) => p.due)).toEqual(["2027-03-25"]);
  });

  it("site encerrado ou sem cadastro não gera vencimentos", () => {
    expect(pendingSiteCosts(project(site({ status: "encerrado" })), [], at("2027-06-01"))).toEqual([]);
    expect(pendingSiteCosts(project(null), [], at("2027-06-01"))).toEqual([]);
  });

  it("chave de origem: ida e volta, e rejeita formatos estranhos", () => {
    expect(parseSiteCostKey(siteCostKey("p1", "c1", "2027-03"))).toEqual({ projectId: "p1", costId: "c1", period: "2027-03" });
    expect(parseSiteCostKey("site:p1:c1:unico")?.period).toBe("unico");
    expect(parseSiteCostKey("site:p1:c1:março")).toBeNull();
    expect(parseSiteCostKey("outro:p1:c1:2027")).toBeNull();
    expect(parseSiteCostKey(null)).toBeNull();
  });
});

describe("resumo do site", () => {
  it("custo mensal equivalente e dias até a renovação", () => {
    const s = site({ costs: [cost(), cost({ id: "c2", recurrence: "anual", amount: 40 }), cost({ id: "c3", recurrence: "unico", amount: 500 })], renewsOn: "2027-03-01" });
    expect(siteMonthlyCost(s)).toBe(33.23);
    expect(siteMonthlyCost({ ...s, status: "encerrado" })).toBe(0);
    expect(daysToRenewal(s, at("2027-02-15"))).toBe(14);
    expect(daysToRenewal(s, at("2027-03-03"))).toBe(-2);
    expect(daysToRenewal({ ...s, renewsOn: null }, at("2027-02-15"))).toBeNull();
  });
});
