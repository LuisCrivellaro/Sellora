import type { Project, ProjectSite, SiteCost, SiteCostCategory, Transaction } from "../types";

/**
 * Custos dos sites vendidos (Fase 2A). Cada vencimento de um custo vira, no
 * máximo uma vez, um lançamento de despesa no financeiro. A chave de origem
 * (`Transaction.sourceKey`) amarra o lançamento ao vencimento: lançado ou
 * cancelado, o mesmo período (mês, ano ou "único") daquele custo nunca volta a
 * aparecer como pendente — mudar o dia do vencimento não duplica o mês.
 *
 * Datas de calendário em "AAAA-MM-DD" (sem fuso): comparação por texto.
 */

/** Quantos dias à frente os vencimentos já podem ser lançados. */
export const SITE_COST_HORIZON_DAYS = 30;
/** Freio contra listas enormes (ex.: primeiro vencimento muitos anos atrás). */
const MAX_OCCURRENCES_PER_COST = 120;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Data de calendário válida (rejeita 2027-02-30). */
export function isCalendarDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Soma meses mantendo o dia; em mês mais curto, usa o último dia (31/01 + 1 mês = 28/02). */
export function addCalendarMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${pad(month + 1)}-${pad(Math.min(d, last))}`;
}

export function addCalendarDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + days));
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
}

/** Hoje no fuso local, como data de calendário. */
export function localToday(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const formatCalendarDate = (date: string) => date.split("-").reverse().join("/");

const SITE_KEY_PREFIX = "site:";

/** Período cobrado por um vencimento: "AAAA-MM" (mensal), "AAAA" (anual) ou "unico". */
export function costPeriod(recurrence: SiteCost["recurrence"], due: string): string {
  return recurrence === "mensal" ? due.slice(0, 7) : recurrence === "anual" ? due.slice(0, 4) : "unico";
}

const PERIOD_RE = /^(\d{4}(-\d{2})?|unico)$/;

export function siteCostKey(projectId: string, costId: string, period: string): string {
  return `${SITE_KEY_PREFIX}${projectId}:${costId}:${period}`;
}

export function parseSiteCostKey(key: string | null | undefined): { projectId: string; costId: string; period: string } | null {
  if (!key?.startsWith(SITE_KEY_PREFIX)) return null;
  const parts = key.slice(SITE_KEY_PREFIX.length).split(":");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !PERIOD_RE.test(parts[2])) return null;
  return { projectId: parts[0], costId: parts[1], period: parts[2] };
}

/** Vencimentos de um custo até `until` (inclusive), respeitando o último vencimento. */
export function costOccurrences(cost: Pick<SiteCost, "recurrence" | "firstDue" | "endsOn">, until: string): string[] {
  const limit = cost.endsOn && cost.endsOn < until ? cost.endsOn : until;
  if (cost.firstDue > limit) return [];
  if (cost.recurrence === "unico") return [cost.firstDue];
  const step = cost.recurrence === "anual" ? 12 : 1;
  const out: string[] = [];
  for (let k = 0; k < MAX_OCCURRENCES_PER_COST; k++) {
    const due = addCalendarMonths(cost.firstDue, k * step);
    if (due > limit) break;
    out.push(due);
  }
  return out;
}

export interface PendingSiteCost {
  key: string;
  costId: string;
  label: string;
  category: SiteCostCategory;
  amount: number;
  due: string;
  description: string;
}

function occurrenceLabel(cost: SiteCost, due: string): string {
  if (cost.recurrence === "mensal") return ` · ${due.slice(5, 7)}/${due.slice(0, 4)}`;
  if (cost.recurrence === "anual") return ` · ${due.slice(0, 4)}`;
  return "";
}

export function siteCostDescription(project: Pick<Project, "title">, site: Pick<ProjectSite, "domain">, cost: SiteCost, due: string): string {
  return `${cost.label} · ${site.domain || project.title}${occurrenceLabel(cost, due)}`.slice(0, 140);
}

/**
 * Vencimentos ainda não lançados até hoje + horizonte. Site encerrado não gera
 * novos vencimentos. Lançamento cancelado conta como lançado (foi uma escolha).
 */
export function pendingSiteCosts(
  project: Pick<Project, "id" | "title" | "site">,
  transactions: Pick<Transaction, "sourceKey">[],
  now: Date = new Date(),
  horizonDays = SITE_COST_HORIZON_DAYS,
): PendingSiteCost[] {
  const site = project.site;
  if (!site || site.status === "encerrado") return [];
  const until = addCalendarDays(localToday(now), horizonDays);
  const taken = new Set(transactions.map((t) => t.sourceKey).filter(Boolean));
  const out: PendingSiteCost[] = [];
  for (const cost of site.costs) {
    for (const due of costOccurrences(cost, until)) {
      const key = siteCostKey(project.id, cost.id, costPeriod(cost.recurrence, due));
      if (taken.has(key)) continue;
      out.push({ key, costId: cost.id, label: cost.label, category: cost.category, amount: cost.amount, due, description: siteCostDescription(project, site, cost, due) });
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.label.localeCompare(b.label));
}

/** Custo recorrente do site convertido para mês (anual ÷ 12). Custos únicos ficam de fora. */
export function siteMonthlyCost(site: Pick<ProjectSite, "costs" | "status"> | null): number {
  if (!site || site.status === "encerrado") return 0;
  const cents = site.costs.reduce((sum, c) => sum + (c.recurrence === "mensal" ? Math.round(c.amount * 100) : c.recurrence === "anual" ? Math.round((c.amount * 100) / 12) : 0), 0);
  return cents / 100;
}

/** Dias até a renovação (negativo = vencida). null sem data ou com site encerrado. */
export function daysToRenewal(site: Pick<ProjectSite, "renewsOn" | "status"> | null, now: Date = new Date()): number | null {
  if (!site?.renewsOn || site.status === "encerrado") return null;
  const [y, m, d] = site.renewsOn.split("-").map(Number);
  const today = localToday(now).split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today[0], today[1] - 1, today[2])) / 86_400_000);
}
