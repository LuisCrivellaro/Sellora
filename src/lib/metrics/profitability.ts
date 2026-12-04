import { addCalendarDays, addCalendarMonths, costOccurrences, costPeriod, isCalendarDate, localToday, siteCostKey } from "../sites/costs";
import type { Database, Project } from "../types";
import { round2 } from "../utils";
import { contractValueOf } from "./finance";

/**
 * Rentabilidade (Fase 2C): receita, custos, lucro e margem em três bases.
 *
 * - Realizado: dinheiro que entrou e saiu — pagamentos registrados, pela data do
 *   pagamento (inclusive em lançamento cancelado depois, como no fluxo de caixa).
 * - Previsto: tudo o que está lançado e não cancelado, pelo valor e vencimento.
 * - Estimado: o previsto mais o que ainda não foi lançado — saldo dos contratos
 *   (valor contratado − receitas lançadas no projeto), esperado no prazo do
 *   projeto ou hoje se o prazo passou, e os vencimentos programados dos custos
 *   de site (Fase 2A) que ainda não viraram lançamento.
 *
 * Custos sem projeto (ferramentas, marketing…) entram no total e na linha
 * "Sem projeto"; não são rateados entre projetos. Margem só existe com receita.
 * Datas comparadas como calendário local "AAAA-MM-DD".
 */

export type ProfitBasis = "real" | "planned" | "estimated";
export type ProfitPeriodKey = "mes" | "ano" | "ano_passado" | "proximos_12m" | "tudo";

export const PROFIT_PERIODS: { value: ProfitPeriodKey; label: string }[] = [
  { value: "mes", label: "Este mês" },
  { value: "ano", label: "Este ano" },
  { value: "ano_passado", label: "Ano passado" },
  { value: "proximos_12m", label: "Próximos 12 meses" },
  { value: "tudo", label: "Tudo" },
];

export const PROFIT_BASES: { value: ProfitBasis; label: string; description: string }[] = [
  { value: "real", label: "Realizado", description: "Dinheiro que entrou e saiu, pela data do pagamento." },
  { value: "planned", label: "Previsto", description: "Tudo o que está lançado, pelo vencimento." },
  { value: "estimated", label: "Estimado", description: "Previsto mais o saldo dos contratos e os custos de site ainda não lançados." },
];

/** Projeção de custos recorrentes quando o período não tem fim ("Tudo"). */
export const PROFIT_ESTIMATE_MONTHS = 12;

export interface ProfitTotals {
  revenue: number;
  costs: number;
  profit: number;
  /** Lucro ÷ receita, em %; null sem receita. */
  margin: number | null;
}

export type ProfitTriple = Record<ProfitBasis, ProfitTotals>;

export interface ProfitRow extends ProfitTriple {
  key: string;
  label: string;
  detail: string;
  projectId: string | null;
}

export interface ProfitPeriod {
  key: ProfitPeriodKey;
  label: string;
  /** Início incluído e fim excluído (AAAA-MM-DD); null = sem limite. */
  from: string | null;
  to: string | null;
}

export interface ProfitabilityReport {
  period: ProfitPeriod;
  totals: ProfitTriple;
  byProject: ProfitRow[];
  byClient: ProfitRow[];
  byMonth: ProfitRow[];
  /** O que o estimado soma ao previsto, no período. */
  estimateParts: { contractBacklog: number; siteCosts: number };
  hasData: boolean;
}

interface Entry {
  bases: ProfitBasis[];
  kind: "receita" | "custo";
  amount: number;
  date: string;
  clientId: string | null;
  projectId: string | null;
  origin: "lancamento" | "contrato" | "site";
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Data ISO (ou já de calendário) → "AAAA-MM-DD" no fuso local. */
export function calendarOf(value: string): string {
  return isCalendarDate(value) ? value : localToday(new Date(value));
}

export function monthLabel(month: string): string {
  return `${MONTHS[Number(month.slice(5, 7)) - 1]}/${month.slice(0, 4)}`;
}

export function profitPeriod(key: ProfitPeriodKey, now: Date = new Date()): ProfitPeriod {
  const today = localToday(now);
  const label = PROFIT_PERIODS.find((p) => p.value === key)?.label ?? key;
  const year = Number(today.slice(0, 4));
  switch (key) {
    case "mes": {
      const from = `${today.slice(0, 7)}-01`;
      return { key, label, from, to: addCalendarMonths(from, 1) };
    }
    case "ano":
      return { key, label, from: `${year}-01-01`, to: `${year + 1}-01-01` };
    case "ano_passado":
      return { key, label, from: `${year - 1}-01-01`, to: `${year}-01-01` };
    case "proximos_12m":
      return { key, label, from: today, to: addCalendarMonths(today, 12) };
    default:
      return { key: "tudo", label, from: null, to: null };
  }
}

export function profitTotals(revenue: number, costs: number): ProfitTotals {
  const r = round2(revenue);
  const c = round2(costs);
  const profit = round2(r - c);
  return { revenue: r, costs: c, profit, margin: r > 0 ? round2((profit / r) * 100) : null };
}

const inPeriod = (date: string, p: ProfitPeriod) => (!p.from || date >= p.from) && (!p.to || date < p.to);

function entries(db: Pick<Database, "projects" | "transactions">, period: ProfitPeriod, now: Date): Entry[] {
  const today = localToday(now);
  const projects = new Map(db.projects.map((p) => [p.id, p]));
  const clientOf = (clientId: string | null, projectId: string | null) => clientId ?? (projectId ? (projects.get(projectId)?.clientId ?? null) : null);
  const out: Entry[] = [];

  for (const t of db.transactions) {
    const clientId = clientOf(t.clientId, t.projectId);
    for (const p of t.payments) out.push({ bases: ["real"], kind: t.kind, amount: p.amount, date: calendarOf(p.date), clientId, projectId: t.projectId, origin: "lancamento" });
    if (!t.cancelled) out.push({ bases: ["planned", "estimated"], kind: t.kind, amount: t.amount, date: calendarOf(t.dueDate), clientId, projectId: t.projectId, origin: "lancamento" });
  }

  // Saldo dos contratos ainda não lançado como receita.
  for (const p of db.projects) {
    const invoiced = db.transactions.filter((t) => t.projectId === p.id && t.kind === "receita" && !t.cancelled).reduce((s, t) => s + t.amount, 0);
    const backlog = round2(contractValueOf(p) - invoiced);
    if (backlog <= 0) continue;
    const due = calendarOf(p.dueDate);
    out.push({ bases: ["estimated"], kind: "receita", amount: backlog, date: due > today ? due : today, clientId: p.clientId, projectId: p.id, origin: "contrato" });
  }

  // Vencimentos programados dos custos de site que ainda não viraram lançamento.
  const taken = new Set(db.transactions.map((t) => t.sourceKey).filter(Boolean));
  const until = period.to ? lastDay(period.to) : addCalendarMonths(today, PROFIT_ESTIMATE_MONTHS);
  for (const p of db.projects) {
    const site = p.site;
    if (!site || site.status === "encerrado") continue;
    for (const cost of site.costs) {
      for (const due of costOccurrences(cost, until)) {
        if (taken.has(siteCostKey(p.id, cost.id, costPeriod(cost.recurrence, due)))) continue;
        out.push({ bases: ["estimated"], kind: "custo", amount: cost.amount, date: due, clientId: p.clientId, projectId: p.id, origin: "site" });
      }
    }
  }

  return out.filter((e) => e.amount > 0 && inPeriod(e.date, period));
}

/** Último dia incluído de um período cujo fim é excluído. */
const lastDay = (to: string) => addCalendarDays(to, -1);

function totalsOf(list: Entry[]): ProfitTriple {
  const pick = (basis: ProfitBasis, kind: Entry["kind"]) => list.filter((e) => e.kind === kind && e.bases.includes(basis)).reduce((s, e) => s + e.amount, 0);
  return {
    real: profitTotals(pick("real", "receita"), pick("real", "custo")),
    planned: profitTotals(pick("planned", "receita"), pick("planned", "custo")),
    estimated: profitTotals(pick("estimated", "receita"), pick("estimated", "custo")),
  };
}

function groupRows(list: Entry[], keyOf: (e: Entry) => string, describe: (key: string, rows: Entry[]) => Omit<ProfitRow, keyof ProfitTriple | "key">): ProfitRow[] {
  const groups = new Map<string, Entry[]>();
  for (const e of list) {
    const k = keyOf(e);
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return [...groups.entries()].map(([key, rows]) => ({ key, ...describe(key, rows), ...totalsOf(rows) }));
}

function monthsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let m = `${first}-01`; m.slice(0, 7) <= last && out.length < 240; m = addCalendarMonths(m, 1)) out.push(m.slice(0, 7));
  return out;
}

const NONE = "__none__";

export function profitabilityReport(db: Pick<Database, "projects" | "transactions" | "clients">, periodKey: ProfitPeriodKey, now: Date = new Date()): ProfitabilityReport {
  const period = profitPeriod(periodKey, now);
  const list = entries(db, period, now);
  const projects = new Map<string, Project>(db.projects.map((p) => [p.id, p]));
  const clientName = (id: string | null) => (id ? (db.clients.find((c) => c.id === id)?.name ?? "Cliente removido") : "");

  const byProject = groupRows(list, (e) => e.projectId ?? NONE, (key) => {
    if (key === NONE) return { label: "Sem projeto", detail: "Lançamentos gerais, sem rateio", projectId: null };
    const p = projects.get(key);
    const detail = [clientName(p?.clientId ?? null), p?.contractCancelledAt ? "contrato cancelado" : ""].filter(Boolean).join(" · ");
    return { label: p?.title ?? "Projeto removido", detail, projectId: p ? key : null };
  });

  const byClient = groupRows(list, (e) => e.clientId ?? NONE, (key, rows) => {
    if (key === NONE) return { label: "Sem cliente", detail: "Lançamentos gerais, sem rateio", projectId: null };
    const n = new Set(rows.map((r) => r.projectId).filter(Boolean)).size;
    return { label: clientName(key), detail: n === 1 ? "1 projeto" : `${n} projetos`, projectId: null };
  });

  const months = list.map((e) => e.date.slice(0, 7)).sort();
  const first = period.from ? period.from.slice(0, 7) : months[0];
  const last = period.to ? lastDay(period.to).slice(0, 7) : months.at(-1);
  const byMonthMap = new Map(groupRows(list, (e) => e.date.slice(0, 7), () => ({ label: "", detail: "", projectId: null })).map((r) => [r.key, r]));
  const byMonth = first && last ? monthsBetween(first, last).map((m) => ({ ...(byMonthMap.get(m) ?? { key: m, ...totalsOf([]) }), key: m, label: monthLabel(m), detail: "", projectId: null })) : [];

  // Projetos e clientes com valor contratado aparecem primeiro; "Sem projeto/cliente" por último.
  const order = (rows: ProfitRow[]) => rows.sort((a, b) => (a.key === NONE ? 1 : 0) - (b.key === NONE ? 1 : 0) || b.estimated.revenue - a.estimated.revenue || a.label.localeCompare(b.label, "pt-BR"));
  const sumOrigin = (origin: Entry["origin"]) => round2(list.filter((e) => e.origin === origin).reduce((s, e) => s + e.amount, 0));

  return {
    period,
    totals: totalsOf(list),
    byProject: order(byProject),
    byClient: order(byClient),
    byMonth,
    estimateParts: { contractBacklog: sumOrigin("contrato"), siteCosts: sumOrigin("site") },
    hasData: list.length > 0,
  };
}

