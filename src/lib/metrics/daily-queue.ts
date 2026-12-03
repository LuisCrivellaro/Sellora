import { leadStageMeta, OPEN_STAGES, segmentMeta, SEGMENTS } from "@/lib/constants";
import { DAY, startOfDay } from "@/lib/dates";
import { demoReviewStage } from "@/lib/demos/whatsapp";
import type { Activity, Database, Lead, LeadStage, Segment } from "@/lib/types";
import { daysSince } from "./home";

/**
 * Inteligência comercial (Fase 1C). Tudo aqui é contagem e regra explícita sobre dados do CRM: nenhuma previsão.
 * Cada ponto da fila do dia vem com o motivo; a conversão por segmento só aparece com amostra mínima.
 */

export interface QueuePart {
  label: string;
  points: number;
}

export interface QueueItem {
  lead: Lead;
  points: number;
  parts: QueuePart[];
  /** Sugestão de próximo passo, derivada da regra de maior peso. */
  action: string;
}

/** Nota da última auditoria do site do lead (0–100), quando houver. */
export type AuditScores = Map<string, { overall: number | null; createdAt: string }>;

export interface ProspectSignal {
  classification: "HOT" | "WARM" | "LOW" | "SKIP";
  score: number;
}

const PROSPECT = /Prospecção IA[^\n]*?\b(HOT|WARM|LOW|SKIP)\b[^\n]*?\b(\d{1,3})\/100/;

/**
 * Score da Prospecção IA guardado no CRM (primeira linha das notas ou atividade de importação).
 * O resultado estruturado só existe no navegador que pesquisou; o texto vale em qualquer aparelho.
 */
export function prospectSignal(lead: Lead, activities: Activity[]): ProspectSignal | null {
  const sources = [lead.notes, ...activities.filter((a) => a.leadId === lead.id && a.type === "nota").map((a) => a.description)];
  for (const text of sources) {
    const match = text?.match(PROSPECT);
    if (match) {
      const score = Number(match[2]);
      if (score >= 0 && score <= 100) return { classification: match[1] as ProspectSignal["classification"], score };
    }
  }
  return null;
}

const STAGE_POINTS: Partial<Record<LeadStage, number>> = { novo: 4, qualificado: 8, contatado: 10, respondeu: 18, diagnostico: 16, proposta: 18, negociacao: 22 };
const CONTACTED: LeadStage[] = ["contatado", "respondeu", "diagnostico", "proposta", "negociacao"];

/** Última movimentação do lead: contato, atividade registrada ou criação. */
export function lastMovement(lead: Lead, activities: Activity[]): string {
  let last = lead.lastContactAt ?? lead.createdAt;
  for (const a of activities) {
    if (a.leadId !== lead.id) continue;
    const at = a.completedAt ?? a.createdAt;
    if (at > last) last = at;
  }
  return last;
}

/**
 * Fila do dia: leads abertos ordenados por pontos com motivo. Sinais: score da prospecção (ou prioridade),
 * nota da auditoria do site, etapa, dias sem contato, demo pronta/aprovada e próxima ação vencida ou agendada.
 */
export function dailyQueue(db: Pick<Database, "leads" | "activities">, now = new Date(), audits: AuditScores = new Map()): QueueItem[] {
  const today = startOfDay(now).getTime();
  const items: QueueItem[] = [];
  for (const lead of db.leads) {
    if (!OPEN_STAGES.includes(lead.stage)) continue;
    const parts: QueuePart[] = [];
    const add = (points: number, label: string) => { if (points) parts.push({ points, label }); };

    const prospect = prospectSignal(lead, db.activities);
    if (prospect) add(Math.round(prospect.score * 0.25), `Prospecção ${prospect.classification} · ${prospect.score}/100`);
    else add(lead.priority === "alta" ? 15 : lead.priority === "media" ? 10 : 5, `Prioridade ${lead.priority === "media" ? "média" : lead.priority} (sem score da prospecção)`);

    const audit = audits.get(lead.id);
    if (audit?.overall != null) add(Math.round((100 - audit.overall) * 0.2), `Site atual com nota ${audit.overall}/100 na auditoria`);
    else if (lead.websiteSituation === "sem_site") add(12, "Sem site próprio");

    add(STAGE_POINTS[lead.stage] ?? 0, `Etapa: ${leadStageMeta[lead.stage].label}`);

    const silent = daysSince(lead.lastContactAt, now);
    if (silent === null) {
      if (!CONTACTED.includes(lead.stage)) add(8, "Ainda sem primeiro contato");
    } else if (silent >= 3) add(Math.min(20, silent * 2), `${silent} dias sem contato`);

    const demo = lead.demo ? demoReviewStage(lead.demo, lead.phone) : null;
    if (demo === "approved") add(20, "Demo aprovada, ainda não enviada");
    else if (demo === "pending") add(10, "Demo pronta para revisar");

    if (lead.nextActionAt) {
      const due = startOfDay(lead.nextActionAt).getTime();
      const late = Math.round((today - due) / DAY);
      if (late > 0) add(Math.min(25, 12 + late), `Próxima ação vencida há ${late} dia${late === 1 ? "" : "s"}`);
      else if (late === 0) add(12, "Próxima ação para hoje");
      else add(-15, `Próxima ação agendada para daqui a ${-late} dia${late === -1 ? "" : "s"}`);
    }

    const points = parts.reduce((s, p) => s + p.points, 0);
    items.push({ lead, points, parts: parts.sort((a, b) => b.points - a.points), action: suggestAction(lead, demo, silent) });
  }
  return items.sort((a, b) => b.points - a.points || b.lead.potentialValue - a.lead.potentialValue || a.lead.name.localeCompare(b.lead.name));
}

function suggestAction(lead: Lead, demo: ReturnType<typeof demoReviewStage> | null, silent: number | null): string {
  if (lead.nextAction.trim() && lead.nextActionAt) return lead.nextAction.trim();
  if (demo === "approved") return "Enviar a demo aprovada";
  if (demo === "pending") return "Revisar a demo e a mensagem";
  if (silent === null && !CONTACTED.includes(lead.stage)) return "Fazer o primeiro contato";
  if (lead.stage === "proposta" || lead.stage === "negociacao") return "Retomar a proposta";
  if (silent !== null && silent >= 3) return "Retomar o contato";
  return lead.nextAction.trim() || "Definir a próxima ação";
}

export interface StalledLead {
  lead: Lead;
  days: number;
  since: string;
}

/** Leads abertos sem nenhuma movimentação (contato ou atividade) há `minDays` dias ou mais. */
export function stalledLeads(db: Pick<Database, "leads" | "activities">, now = new Date(), minDays = 14): StalledLead[] {
  const out: StalledLead[] = [];
  for (const lead of db.leads) {
    if (!OPEN_STAGES.includes(lead.stage)) continue;
    const since = lastMovement(lead, db.activities);
    const days = daysSince(since, now) ?? 0;
    if (days >= minDays) out.push({ lead, days, since });
  }
  return out.sort((a, b) => b.days - a.days);
}

export interface SegmentConversion {
  segment: Segment;
  label: string;
  won: number;
  lost: number;
  /** Leads decididos (ganhos + perdidos): a amostra da taxa. */
  decided: number;
  open: number;
  /** Ganhos ÷ decididos, em %, só com amostra mínima; senão null. */
  rate: number | null;
}

/** Conversão real por segmento: ganhos ÷ (ganhos + perdidos). Sem amostra mínima, a taxa fica vazia. */
export function segmentConversion(leads: Lead[], minSample = 5): SegmentConversion[] {
  return SEGMENTS.map((segment) => {
    const of = leads.filter((l) => l.segment === segment);
    const won = of.filter((l) => l.stage === "ganho").length;
    const lost = of.filter((l) => l.stage === "perdido").length;
    const decided = won + lost;
    return { segment, label: segmentMeta[segment].label, won, lost, decided, open: of.length - decided, rate: decided >= minSample ? Math.round((won / decided) * 1000) / 10 : null };
  }).filter((s) => s.decided + s.open > 0).sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.decided - a.decided);
}
