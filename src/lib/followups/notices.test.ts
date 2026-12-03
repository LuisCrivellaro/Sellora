import { describe, expect, it } from "vitest";
import { createSeed, normalizeDatabase } from "../data/seed";
import { settingsSchema } from "../data/row-schemas";
import type { Activity, Lead, Project, Proposal } from "../types";
import { buildNotices, stageEnteredAt, touchesInStage } from "./notices";
import { noticeView, pruneNoticeState } from "./notice-state";
import { DEFAULT_FOLLOW_UP_RULES, followUpRulesComplete, noticesMuted, normalizeFollowUpRules } from "./rules";

const NOW = new Date("2026-12-03T12:00:00");
const iso = (daysAgo: number, minutes = 0) => new Date(NOW.getTime() - daysAgo * 86_400_000 + minutes * 60_000).toISOString();
const rules = (over: Partial<typeof DEFAULT_FOLLOW_UP_RULES> = {}) => ({ ...structuredClone(DEFAULT_FOLLOW_UP_RULES), ...over });

function lead(over: Partial<Lead> & { id: string }): Lead {
  return {
    name: over.id, city: "Campinas", uf: "SP", segment: "restaurantes", source: "manual", website: null, websiteSituation: "desatualizado", stage: "contatado", priority: "media",
    phone: "", email: "", instagram: "", potentialValue: 590, lastContactAt: null, nextAction: "", nextActionAt: null, notes: "", clientId: null, lostReason: "",
    createdAt: iso(40), updatedAt: iso(40), demo: null, ...over,
  } as Lead;
}
const act = (over: Partial<Activity> & { leadId: string | null }): Activity => ({ id: `a${Math.random().toString(36).slice(2, 8)}`, clientId: null, projectId: null, type: "whatsapp", description: "", dueAt: null, completedAt: null, createdAt: iso(30), ...over });
const db = (over: { leads?: Lead[]; activities?: Activity[]; proposals?: Proposal[]; projects?: Project[] }) => ({ leads: [], activities: [], proposals: [], projects: [], clients: [], ...over });

describe("toques na etapa", () => {
  it("conta contatos desde a entrada na etapa, inclusive o que levou a ela", () => {
    const l = lead({ id: "l", stage: "contatado", lastContactAt: iso(4) });
    const activities = [
      act({ leadId: "l", completedAt: iso(20, -5) }), // contato que moveu para Contatado (5 min antes da mudança)
      act({ leadId: "l", type: "etapa", description: "Etapa: Qualificado → Contatado", completedAt: iso(20), createdAt: iso(20) }),
      act({ leadId: "l", completedAt: iso(10) }),
      act({ leadId: "l", type: "email", completedAt: iso(4) }),
      act({ leadId: "l", completedAt: iso(30) }), // antes da etapa: não conta
      act({ leadId: "outro", completedAt: iso(3) }),
    ];
    expect(stageEnteredAt(l, activities)).toBe(iso(20));
    expect(touchesInStage(l, activities)).toBe(3);
    expect(touchesInStage(lead({ id: "s", lastContactAt: iso(2) }), [])).toBe(1);
  });
});

describe("renovação de site", () => {
  const project = (renewsOn: string | null, status: "publicado" | "encerrado" = "publicado") => ({
    id: "p1", clientId: "c", proposalId: null, title: "Site Padaria", siteType: "landing", stage: "entrega", startDate: iso(90), dueDate: iso(60), contractValue: 990, tasks: [],
    previewUrl: "", publishedUrl: "https://padaria.com.br", publishedAt: iso(60), deliveredAt: iso(60), contractCancelledAt: null, notes: "", createdAt: iso(90), updatedAt: iso(60),
    site: { domain: "padaria.com.br", provider: "", status, renewsOn, notes: "", costs: [], updatedAt: iso(60) },
  }) as Project;

  it("avisa 30 dias antes, fica urgente a 7 dias ou vencida, e respeita o liga/desliga", () => {
    expect(buildNotices(db({ projects: [project("2027-01-03")] }), rules(), NOW)).toEqual([]);
    const soon = buildNotices(db({ projects: [project("2027-01-02")] }), rules(), NOW);
    expect(soon).toMatchObject([{ kind: "site_renewal", key: "site:p1:2027-01-02", title: "Renovação do site: padaria.com.br", detail: "Renova em 30 dias (02/01/2027).", urgent: false, href: "/projetos?id=p1" }]);
    expect(buildNotices(db({ projects: [project("2026-12-10")] }), rules(), NOW)[0].urgent).toBe(true);
    expect(buildNotices(db({ projects: [project("2026-12-01")] }), rules(), NOW)[0].detail).toBe("Venceu há 2 dias (01/12/2026). Depois de renovar, atualize a data no projeto.");
    expect(buildNotices(db({ projects: [project("2026-12-10", "encerrado"), project(null)] }), rules(), NOW)).toEqual([]);
    const off = rules({ kinds: { ...DEFAULT_FOLLOW_UP_RULES.kinds, site_renewal: false } });
    expect(buildNotices(db({ projects: [project("2026-12-10")] }), off, NOW)).toEqual([]);
  });
});

describe("avisos", () => {
  it("cadência por etapa, intervalo mínimo e limite de toques", () => {
    const leads = [
      lead({ id: "cedo", stage: "contatado", lastContactAt: iso(2) }),
      lead({ id: "na_hora", stage: "contatado", lastContactAt: iso(3) }),
      lead({ id: "limite", stage: "contatado", lastContactAt: iso(5) }),
      lead({ id: "novo", stage: "novo" }),
    ];
    const activities = [1, 2, 3].map((n) => act({ leadId: "limite", completedAt: iso(5 + n) }));
    const notices = buildNotices(db({ leads, activities }), rules(), NOW);
    // Mais antigo primeiro (nenhum é urgente).
    expect(notices.map((n) => n.key)).toEqual(["limit:limite:contatado:3", `follow:na_hora:${iso(3)}`]);
    expect(notices[1].detail).toBe("3 dias desde o último contato · Contatado · toque 2 de 3");
    expect(notices[0].title).toBe("Limite de toques: limite");
    // Intervalo mínimo maior que a cadência adia o aviso.
    expect(buildNotices(db({ leads, activities }), rules({ minIntervalDays: 4 }), NOW).map((n) => n.leadId)).toEqual(["limite"]);
  });

  it("um aviso por lead: próxima ação vencida vence a proposta e a cadência; follow-up agendado substitui", () => {
    const proposal = { id: "p1", leadId: "a", status: "enviada", sentAt: iso(9), recipientName: "A", title: "Site" } as Proposal;
    const leads = [
      lead({ id: "a", stage: "proposta", lastContactAt: iso(9), nextAction: "Ligar", nextActionAt: iso(1) }),
      lead({ id: "b", stage: "proposta", lastContactAt: iso(9) }),
      lead({ id: "c", stage: "contatado", lastContactAt: iso(9) }),
      lead({ id: "d", stage: "contatado", lastContactAt: iso(9) }),
    ];
    const activities = [
      act({ leadId: "c", type: "follow_up", description: "Retomar", dueAt: iso(-2) }), // agendado para depois: sem cadência
      act({ leadId: "d", type: "follow_up", description: "Retomar d", dueAt: iso(1) }), // vencido: só ele
    ];
    const notices = buildNotices(db({ leads, activities, proposals: [proposal, { ...proposal, id: "p2", leadId: "b" }] }), rules(), NOW);
    const byLead = (id: string) => notices.filter((n) => n.leadId === id).map((n) => n.kind);
    expect(byLead("a")).toEqual(["next_action"]);
    expect(byLead("b")).toEqual(["proposal_no_reply"]);
    expect(byLead("c")).toEqual([]);
    expect(byLead("d")).toEqual(["activity_due"]);
    expect(notices.find((n) => n.leadId === "b")?.key).toBe(`prop:p2:${iso(9)}`);
    expect(new Set(notices.map((n) => n.key)).size).toBe(notices.length);
  });

  it("chave muda só com fato novo: novo contato reinicia a proposta e a cadência", () => {
    const proposal = { id: "p", leadId: "x", status: "enviada", sentAt: iso(12), recipientName: "X", title: "Site" } as Proposal;
    const before = buildNotices(db({ leads: [lead({ id: "x", stage: "proposta", lastContactAt: iso(12) })], proposals: [proposal] }), rules(), NOW);
    const again = buildNotices(db({ leads: [lead({ id: "x", stage: "proposta", lastContactAt: iso(12) })], proposals: [proposal] }), rules(), NOW);
    expect(again.map((n) => n.key)).toEqual(before.map((n) => n.key));
    const afterContact = buildNotices(db({ leads: [lead({ id: "x", stage: "proposta", lastContactAt: iso(1) })], proposals: [proposal] }), rules(), NOW);
    expect(afterContact).toEqual([]);
  });

  it("projetos atrasados, falhas de geração, tipos desligados e silêncio", () => {
    const project = { id: "pr", title: "Site Cantina", dueDate: iso(3), stage: "desenvolvimento", tasks: [] } as unknown as Project;
    const failures = [{ id: "j1", leadId: "z", error: "Claude não respondeu", phase: "Código" }, { id: "j2", leadId: "z", error: "outra", phase: "QA" }];
    const all = buildNotices(db({ leads: [lead({ id: "z", stage: "qualificado" })], projects: [project] }), rules(), NOW, failures);
    expect(all.map((n) => n.kind)).toEqual(["project_late", "generation_failed"]);
    expect(all[1]).toMatchObject({ title: "Falha na geração: z", detail: "Claude não respondeu" });
    const off = rules({ kinds: { ...DEFAULT_FOLLOW_UP_RULES.kinds, project_late: false } });
    expect(buildNotices(db({ projects: [project] }), off, NOW)).toEqual([]);
    expect(buildNotices(db({ projects: [project] }), rules({ mutedUntil: iso(-1) }), NOW)).toEqual([]);
    expect(buildNotices(db({ projects: [project] }), rules({ mutedUntil: iso(1) }), NOW)).toHaveLength(1);
    expect(noticesMuted(rules({ enabled: false }), NOW)).toEqual({ muted: true, until: null });
  });

  it("roda sobre a base de demonstração sem chaves repetidas", () => {
    const seed = createSeed(NOW);
    const notices = buildNotices(seed, seed.settings.followUps, NOW);
    expect(notices.length).toBeGreaterThan(0);
    expect(new Set(notices.map((n) => n.key)).size).toBe(notices.length);
    const perLead = notices.filter((n) => n.kind !== "activity_due" && n.leadId).map((n) => n.leadId);
    expect(new Set(perLead).size).toBe(perLead.length);
  });
});

describe("regras gravadas", () => {
  it("dados antigos recebem os padrões; valores inválidos voltam ao padrão", () => {
    const seed = createSeed(NOW);
    const old = { ...seed, settings: { ...seed.settings } } as typeof seed;
    delete (old.settings as Partial<typeof old.settings>).followUps;
    expect(normalizeDatabase(old).settings.followUps).toEqual(DEFAULT_FOLLOW_UP_RULES);
    expect(normalizeFollowUpRules({ maxTouches: 99, cadenceDays: { proposta: 7 }, kinds: { project_late: false } })).toMatchObject({ maxTouches: 3, cadenceDays: { proposta: 7, contatado: 3 }, kinds: { project_late: false, next_action: true } });
    expect(followUpRulesComplete(DEFAULT_FOLLOW_UP_RULES)).toBe(true);
    expect(followUpRulesComplete({ ...DEFAULT_FOLLOW_UP_RULES, cadenceDays: { contatado: 3 } })).toBe(false);
    expect(normalizeDatabase(seed)).toBe(seed);
    const parsed = settingsSchema.parse({ ...seed.settings, followUps: undefined });
    expect(parsed.followUps).toEqual(DEFAULT_FOLLOW_UP_RULES);
    expect(settingsSchema.safeParse({ ...seed.settings, followUps: { ...DEFAULT_FOLLOW_UP_RULES, maxTouches: 0 } }).success).toBe(false);
  });
});

describe("estado dos avisos neste aparelho", () => {
  const notice = (key: string, urgent = false) => ({ key, kind: "next_action" as const, title: key, detail: "", href: "/leads", urgent, since: iso(1), leadId: null });

  it("dispensado some, adiado volta depois do prazo, visto deixa de ser novo", () => {
    const state = { seen: { a: iso(1) }, dismissed: { b: iso(1) }, snoozed: { c: iso(-1), d: iso(1) } };
    const view = noticeView([notice("a"), notice("b"), notice("c", true), notice("d", true), notice("e")], state, NOW);
    expect(view.active.map((n) => [n.key, n.unseen])).toEqual([["a", false], ["d", true], ["e", true]]);
    expect(view).toMatchObject({ unseen: 2, urgent: 1, snoozed: 1, dismissed: 1 });
  });

  it("limpa registros velhos de avisos que não existem mais e mantém os atuais", () => {
    const state = { seen: { atual: iso(200), velho: iso(200), recente: iso(5) }, dismissed: { velho2: iso(120) }, snoozed: { vencido: iso(2), ativo: iso(-2) } };
    expect(pruneNoticeState(state, ["atual"], NOW)).toEqual({ seen: { atual: iso(200), recente: iso(5) }, dismissed: {}, snoozed: { ativo: iso(-2) } });
  });
});
