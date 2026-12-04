import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Client, PortfolioEntry, Project, ProjectSite } from "../types";
import { buildPortfolioHtml, portfolioBlockers, portfolioItems, type PortfolioItem } from "./portfolio";

beforeAll(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
});

const consent = (over: Partial<PortfolioEntry> = {}): PortfolioEntry => ({ consent: "autorizado", decidedOn: "2026-11-20", evidence: "WhatsApp, print guardado", showName: true, summary: "Cardápio e reservas.", ...over });
const site = (over: Partial<ProjectSite> = {}): ProjectSite => ({ domain: "padaria.com.br", provider: "", status: "publicado", renewsOn: null, notes: "", costs: [], portfolio: consent(), updatedAt: "2026-11-20T12:00:00.000Z", ...over });
const project = (id: string, over: Partial<Project> = {}): Project => ({
  id, clientId: "c1", proposalId: null, title: `Site ${id}`, siteType: "landing", stage: "entrega", startDate: "2026-09-01T12:00:00.000Z", dueDate: "2026-09-20T12:00:00.000Z",
  contractValue: 990, tasks: [], previewUrl: "", publishedUrl: "https://www.padaria.com.br/", publishedAt: "2026-09-20T12:00:00.000Z", deliveredAt: "2026-09-21T12:00:00.000Z",
  contractCancelledAt: null, site: site(), notes: "", createdAt: "2026-09-01T12:00:00.000Z", updatedAt: "2026-09-21T12:00:00.000Z", ...over,
});
const client: Client = { id: "c1", leadId: "l1", name: "Padaria Estrela", segment: "restaurantes", city: "Campinas", uf: "SP" } as Client;

describe("quem entra no portfólio", () => {
  it("exige autorização registrada, site no ar e endereço", () => {
    expect(portfolioBlockers(project("a"))).toEqual([]);
    expect(portfolioBlockers(project("b", { site: null }))).toEqual(["sem_site"]);
    expect(portfolioBlockers(project("c", { site: site({ portfolio: undefined }) }))).toEqual(["sem_autorizacao"]);
    expect(portfolioBlockers(project("d", { site: site({ portfolio: consent({ consent: "recusado" }), status: "suspenso" }), publishedUrl: "" }))).toEqual(["recusado", "fora_do_ar", "sem_endereco"]);
  });

  it("lista só os elegíveis, do mais recente ao mais antigo, sem o nome quando não autorizado", () => {
    const items = portfolioItems({
      clients: [client],
      projects: [
        project("velho", { deliveredAt: "2026-08-01T12:00:00.000Z" }),
        project("anonimo", { site: site({ portfolio: consent({ showName: false }) }) }),
        project("sem-consentimento", { site: site({ portfolio: undefined }) }),
      ],
    });
    expect(items.map((i) => i.projectId)).toEqual(["anonimo", "velho"]);
    expect(items[0]).toMatchObject({ name: "Restaurantes em Campinas", host: "padaria.com.br", place: "Campinas/SP", year: 2026, leadId: "l1" });
    expect(items[1].name).toBe("Padaria Estrela");
  });
});

describe("exportação estática", () => {
  const item = (over: Partial<PortfolioItem & { image: string | null }> = {}) => ({
    projectId: "p", leadId: null, name: "Padaria Estrela", segment: "Restaurantes", place: "Campinas/SP", url: "https://padaria.com.br/", host: "padaria.com.br", summary: "Cardápio online.", year: 2026, image: "data:image/webp;base64,AAAA", ...over,
  });

  it("gera uma página completa, acessível e com o texto do CRM escapado", () => {
    const html = buildPortfolioHtml({ title: "Portfólio <Sellora>", intro: "Sites para negócios locais.", contact: "WhatsApp (19) 99999-0000", items: [item({ summary: '<script>alert("x")</script>' })], demo: false, generatedAt: new Date(2026, 11, 3, 12) });
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain("<title>Portfólio &lt;Sellora&gt;</title>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).toContain('alt="Página inicial do site Padaria Estrela"');
    expect(html).toContain('href="https://padaria.com.br/" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain("Atualizado em 03/12/2026");
    expect(html).not.toContain("noindex");
    expect(html).not.toContain("Demonstração");
  });

  it("recusa imagem e link estranhos e marca a base de demonstração", () => {
    const html = buildPortfolioHtml({ title: "", intro: "", contact: "", items: [item({ image: "javascript:alert(1)", url: "javascript:alert(1)" })], demo: true, generatedAt: new Date() });
    expect(html).not.toContain("javascript:");
    expect(html).toContain('class="shot none"');
    expect(html).not.toContain('class="visit"');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toContain("Demonstração: dados fictícios. Não publique este arquivo.");
    expect(buildPortfolioHtml({ title: "X", intro: "", contact: "", items: [], demo: false, generatedAt: new Date() })).toContain("Nenhum site no portfólio ainda.");
  });
});

describe("autorização no repositório", () => {
  it("valida, grava, registra no histórico e sobrevive à edição do site", async () => {
    const repo = await import("../data/repository");
    const { getDb } = await import("../data/store");
    repo.startFromScratch();
    const l = repo.createLead({ name: "Padaria Estrela", segment: "restaurantes", city: "Campinas", uf: "SP", source: "manual", website: "", websiteSituation: "sem_site", stage: "qualificado", priority: "alta", phone: "", email: "", instagram: "", potentialValue: 990, nextAction: "", nextActionAt: null, notes: "" });
    const proposal = repo.createProposal({
      recipientName: "Padaria Estrela", leadId: l.id, clientId: null, title: "Site", packageId: "profissional", items: [{ id: "6f1c2f0e-4c1a-4b7e-9a51-2a0f3c5d7e81", description: "Pacote", quantity: 1, unitPrice: 990 }],
      scope: "", discount: 0, deadlineDays: 15, revisions: 2, paymentTerms: "", exclusions: "", validUntil: new Date(Date.now() + 86_400_000).toISOString(), status: "enviada", nextAction: "", notes: "",
    });
    const { project: p } = repo.closeSale(proposal.id);
    const valid = { consent: "autorizado" as const, decidedOn: "2026-11-20", evidence: "WhatsApp, print guardado", showName: false, summary: "Cardápio e reservas." };
    expect(() => repo.updateProjectPortfolio(p.id, valid)).toThrow("Cadastre o site no ar");
    repo.updateProjectSite(p.id, { domain: "padaria.com.br", provider: "", status: "publicado", renewsOn: null, notes: "", costs: [], publishedUrl: "padaria.com.br" });
    expect(() => repo.updateProjectPortfolio(p.id, { ...valid, evidence: "" })).toThrow();
    expect(() => repo.updateProjectPortfolio(p.id, { ...valid, decidedOn: null })).toThrow();
    repo.updateProjectPortfolio(p.id, valid);
    expect(getDb().activities.some((a) => a.description === "Site: portfólio autorizado pelo cliente em 20/11/2026 — WhatsApp, print guardado")).toBe(true);
    repo.updateProjectSite(p.id, { domain: "padaria.com.br", provider: "Hostinger", status: "publicado", renewsOn: null, notes: "", costs: [], publishedUrl: "padaria.com.br" });
    const saved = getDb().projects.find((x) => x.id === p.id)!;
    expect(saved.site?.portfolio).toMatchObject({ consent: "autorizado", showName: false });
    expect(portfolioItems(getDb()).map((i) => i.name)).toEqual(["Restaurantes em Campinas"]);
  });
});
