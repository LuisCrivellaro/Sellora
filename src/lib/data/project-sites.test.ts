import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadInput, ProjectSiteInput, ProposalInput } from "../schemas";

/** Sites vendidos (Fase 2A) no repositório real, em modo local em memória. */
beforeAll(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
});

const DAY = 86_400_000;
const lead: LeadInput = {
  name: "Padaria Estrela", segment: "restaurantes", city: "Campinas", uf: "SP", source: "manual", website: "", websiteSituation: "sem_site",
  stage: "qualificado", priority: "alta", phone: "(19) 98888-1234", email: "", instagram: "", potentialValue: 990, nextAction: "", nextActionAt: null, notes: "",
};
const proposal = (leadId: string): ProposalInput => ({
  recipientName: "Padaria Estrela", leadId, clientId: null, title: "Site", packageId: "profissional",
  items: [{ id: "6f1c2f0e-4c1a-4b7e-9a51-2a0f3c5d7e81", description: "Pacote Profissional", quantity: 1, unitPrice: 990 }], scope: "", discount: 0,
  deadlineDays: 15, revisions: 2, paymentTerms: "", exclusions: "", validUntil: new Date(Date.now() + 15 * DAY).toISOString(),
  status: "enviada", nextAction: "", notes: "",
});
const siteInput = (over: Partial<ProjectSiteInput> = {}): ProjectSiteInput => ({
  domain: "PadariaEstrela.com.br", provider: "Hospedagem X", status: "publicado", renewsOn: "2027-12-01", notes: "",
  publishedUrl: "padariaestrela.com.br",
  costs: [
    { id: "c1", label: "Hospedagem", category: "hospedagem", amount: 29.9, recurrence: "mensal", firstDue: "2027-01-10", endsOn: null },
    { id: "c2", label: "Domínio", category: "dominio", amount: 40, recurrence: "anual", firstDue: "2027-12-01", endsOn: null },
  ],
  ...over,
});
const at = (date: string) => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d, 12); };

async function load() {
  const repo = await import("./repository");
  const { getDb } = await import("./store");
  return { repo, getDb };
}

async function soldProject() {
  const { repo } = await load();
  const l = repo.createLead(lead);
  const p = repo.createProposal(proposal(l.id));
  return repo.closeSale(p.id).project;
}

beforeEach(async () => {
  (await load()).repo.startFromScratch();
});

describe("site no ar do projeto", () => {
  it("grava domínio, provedor, status, renovação e endereço público, com histórico", async () => {
    const { repo, getDb } = await load();
    const project = await soldProject();
    const saved = repo.updateProjectSite(project.id, siteInput());
    expect(saved.publishedUrl).toBe("https://padariaestrela.com.br");
    expect(saved.publishedAt).not.toBeNull();
    expect(saved.site).toMatchObject({ domain: "padariaestrela.com.br", provider: "Hospedagem X", status: "publicado", renewsOn: "2027-12-01" });
    expect(getDb().activities.some((a) => a.projectId === project.id && a.description === "Site: cadastrado (No ar)")).toBe(true);
    repo.updateProjectSite(project.id, siteInput({ status: "suspenso" }));
    expect(getDb().activities.some((a) => a.description === "Site: status No ar → Suspenso")).toBe(true);
  });

  it("recusa site no ar sem endereço, domínio com protocolo e último vencimento antes do primeiro", async () => {
    const { repo } = await load();
    const project = await soldProject();
    expect(() => repo.updateProjectSite(project.id, siteInput({ publishedUrl: "" }))).toThrow();
    expect(() => repo.updateProjectSite(project.id, siteInput({ domain: "https://padaria.com.br/" }))).toThrow();
    expect(() => repo.updateProjectSite(project.id, siteInput({ costs: [{ id: "c1", label: "Hospedagem", category: "hospedagem", amount: 10, recurrence: "mensal", firstDue: "2027-05-01", endsOn: "2027-04-01" }] }))).toThrow();
    expect(() => repo.updateProjectSite(project.id, siteInput({ renewsOn: "2027-02-30" }))).toThrow();
  });
});

describe("custos do site no financeiro", () => {
  it("lança os vencimentos vistos como despesas a pagar, uma vez só", async () => {
    const { repo, getDb } = await load();
    const project = await soldProject();
    repo.updateProjectSite(project.id, siteInput());
    const { pendingSiteCosts } = await import("../sites/costs");
    const now = at("2027-02-15");
    const pending = pendingSiteCosts(getDb().projects.find((p) => p.id === project.id)!, getDb().transactions, now);
    expect(pending.map((p) => p.key)).toEqual([`site:${project.id}:c1:2027-01`, `site:${project.id}:c1:2027-02`, `site:${project.id}:c1:2027-03`]);

    const created = repo.postSiteCosts(project.id, pending.map((p) => p.key), now);
    expect(created).toHaveLength(3);
    expect(created[0]).toMatchObject({ kind: "custo", category: "hospedagem", amount: 29.9, clientId: project.clientId, projectId: project.id, payments: [], cancelled: false });
    expect(new Date(created[0].dueDate).getDate()).toBe(10);
    expect(getDb().activities.some((a) => a.description.startsWith("Financeiro: 3 custos do site lançados"))).toBe(true);

    // Clique repetido (ou outra aba com a mesma lista): nada é duplicado.
    expect(repo.postSiteCosts(project.id, pending.map((p) => p.key), now)).toEqual([]);
    expect(getDb().transactions.filter((t) => t.sourceKey?.startsWith(`site:${project.id}:`))).toHaveLength(3);
  });

  it("cancelado não volta; só lança o que foi visto; encerrado para de gerar", async () => {
    const { repo, getDb } = await load();
    const project = await soldProject();
    repo.updateProjectSite(project.id, siteInput());
    const now = at("2027-02-15");
    const [first] = repo.postSiteCosts(project.id, [`site:${project.id}:c1:2027-01`, "site:outro:c1:2027-01"], now);
    expect(getDb().transactions.filter((t) => t.sourceKey)).toHaveLength(1);
    repo.setTransactionCancelled(first.id, true);
    const { pendingSiteCosts } = await import("../sites/costs");
    const current = () => getDb().projects.find((p) => p.id === project.id)!;
    expect(pendingSiteCosts(current(), getDb().transactions, now).map((p) => p.due)).toEqual(["2027-02-10", "2027-03-10"]);
    repo.updateProjectSite(project.id, siteInput({ status: "encerrado" }));
    expect(pendingSiteCosts(current(), getDb().transactions, now)).toEqual([]);
    expect(repo.postSiteCosts(project.id, [`site:${project.id}:c1:2027-02`], now)).toEqual([]);
  });

  it("exige o site cadastrado", async () => {
    const { repo } = await load();
    const project = await soldProject();
    expect(() => repo.postSiteCosts(project.id, [], at("2027-02-15"))).toThrow("Cadastre o site");
  });
});

describe("banco, importação e dados antigos", () => {
  it("site e chave de origem passam pelo banco e pela validação do servidor", async () => {
    const { repo, getDb } = await load();
    const project = await soldProject();
    repo.updateProjectSite(project.id, siteInput());
    repo.postSiteCosts(project.id, [`site:${project.id}:c1:2027-01`], at("2027-02-15"));
    const { projectToRow, projectFromRow, transactionToRow, transactionFromRow } = await import("./mappers");
    const { splitProject, splitTransaction, databaseToChangeSet } = await import("./sync");
    const { changeSetSchema } = await import("./row-schemas");
    const p = getDb().projects.find((x) => x.id === project.id)!;
    const row = projectToRow(splitProject(p).record);
    expect(projectFromRow(row).site).toEqual(p.site);
    expect(projectFromRow({ ...row, site: { domain: 1 } }).site).toBeNull();
    const tx = getDb().transactions.find((t) => t.sourceKey)!;
    expect(transactionFromRow(transactionToRow(splitTransaction(tx).record)).sourceKey).toBe(tx.sourceKey);
    const parsed = changeSetSchema.safeParse(databaseToChangeSet(getDb()));
    expect(parsed.error?.issues.slice(0, 3) ?? []).toEqual([]);
    const bad = databaseToChangeSet({ ...getDb(), projects: getDb().projects.map((x) => (x.id === p.id ? { ...x, site: { ...x.site!, domain: "http://x" } } : x)) });
    expect(changeSetSchema.safeParse(bad).success).toBe(false);
  });

  it("importação troca o id do projeto também na chave de origem", async () => {
    const { repo, getDb } = await load();
    const project = await soldProject();
    repo.updateProjectSite(project.id, siteInput());
    repo.postSiteCosts(project.id, [`site:${project.id}:c1:2027-01`], at("2027-02-15"));
    const { remapIds } = await import("./import");
    const db = structuredClone(getDb());
    db.projects = db.projects.map((p) => ({ ...p, id: "proj_antigo" }));
    db.transactions = db.transactions.map((t) => (t.projectId ? { ...t, projectId: "proj_antigo", sourceKey: t.sourceKey ? t.sourceKey.replace(project.id, "proj_antigo") : null } : t));
    const out = remapIds(db);
    const newId = out.projects[0].id;
    expect(newId).not.toBe("proj_antigo");
    expect(out.transactions.find((t) => t.sourceKey)?.sourceKey).toBe(`site:${newId}:c1:2027-01`);
  });

  it("dados salvos antes da 2A ganham site null e origem null", async () => {
    const { getDb } = await load();
    const { normalizeDatabase } = await import("./seed");
    await soldProject();
    const old = structuredClone(getDb());
    for (const p of old.projects) delete (p as Partial<typeof p>).site;
    for (const t of old.transactions) delete (t as Partial<typeof t>).sourceKey;
    const fixed = normalizeDatabase(old);
    expect(fixed.projects.every((p) => p.site === null)).toBe(true);
    expect(fixed.transactions.every((t) => t.sourceKey === null)).toBe(true);
  });
});
