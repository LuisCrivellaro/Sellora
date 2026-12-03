import { activityTypeMeta, CONTACT_ACTIVITY_TYPES, leadStageMeta, OPEN_STAGES } from "../constants";
import { DAY, formatShort, startOfDay } from "../dates";
import { projectDeadline } from "../metrics/projects";
import { daysToRenewal, formatCalendarDate } from "../sites/costs";
import type { Activity, CadenceStage, Database, FollowUpRules, Lead, NoticeKind } from "../types";
import { CADENCE_STAGES, noticesMuted } from "./rules";

/**
 * Avisos de follow-up (Fase 1D). Derivados só do estado do CRM e das regras: nada é enviado a ninguém.
 * Cada aviso tem uma chave estável que só muda quando o fato que o gerou muda (novo contato, nova data,
 * novo envio). Assim, dispensar um aviso vale até haver fato novo, e o mesmo aviso nunca aparece duas vezes.
 * Por lead sai no máximo um aviso entre próxima ação, proposta sem resposta e cadência, e nenhum deles quando
 * um follow-up agendado do lead já venceu (ele mesmo é o lembrete). Follow-up agendado para depois ou próxima
 * ação futura substituem a cadência: o próximo passo já está planejado.
 */

export interface Notice {
  key: string;
  kind: NoticeKind;
  title: string;
  detail: string;
  href: string;
  /** Vencido ou muito atrasado: aparece primeiro e acende o sino. */
  urgent: boolean;
  /** Desde quando o aviso vale (ordena os mais antigos primeiro). */
  since: string;
  leadId: string | null;
}

/** Falha de geração de demo guardada neste aparelho (fila do gerador). */
export interface GenerationFailure {
  id: string;
  leadId: string;
  error: string | null;
  phase: string;
}

const TOUCH_TOLERANCE_MS = 10 * 60_000;
/** Antecedência do aviso de renovação de site. */
export const SITE_RENEWAL_NOTICE_DAYS = 30;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const daysAgo = (iso: string, today: number) => Math.round((today - startOfDay(iso).getTime()) / DAY);

/** Entrada na etapa atual: a última mudança de etapa registrada para ela, ou a criação do lead. */
export function stageEnteredAt(lead: Lead, activities: Activity[]): string {
  const arrow = `→ ${leadStageMeta[lead.stage].label}`;
  let at = lead.createdAt;
  for (const a of activities) {
    if (a.leadId !== lead.id || a.type !== "etapa" || !a.description.startsWith("Etapa:") || !a.description.endsWith(arrow)) continue;
    const when = a.completedAt ?? a.createdAt;
    if (when > at) at = when;
  }
  return at;
}

/**
 * Toques na etapa atual: contatos registrados desde a entrada nela, incluindo o que levou à etapa
 * (registrado até 10 minutos antes da mudança). Sem atividade de contato, um último contato na etapa conta como 1.
 */
export function touchesInStage(lead: Lead, activities: Activity[]): number {
  const from = new Date(stageEnteredAt(lead, activities)).getTime() - TOUCH_TOLERANCE_MS;
  const count = activities.filter((a) => a.leadId === lead.id && a.completedAt && CONTACT_ACTIVITY_TYPES.includes(a.type) && new Date(a.completedAt).getTime() >= from).length;
  if (count === 0 && lead.lastContactAt && new Date(lead.lastContactAt).getTime() >= from) return 1;
  return count;
}

function activityHref(a: Activity) {
  if (a.leadId) return `/leads?id=${encodeURIComponent(a.leadId)}`;
  if (a.projectId) return `/projetos?id=${encodeURIComponent(a.projectId)}`;
  if (a.clientId) return `/clientes?id=${encodeURIComponent(a.clientId)}`;
  return "/leads?filtro=follow_up";
}

export function buildNotices(
  db: Pick<Database, "leads" | "activities" | "proposals" | "projects" | "clients">,
  rules: FollowUpRules,
  now = new Date(),
  generationFailures: GenerationFailure[] = [],
): Notice[] {
  if (noticesMuted(rules, now).muted) return [];
  const today = startOfDay(now).getTime();
  const out: Notice[] = [];
  const leadsById = new Map(db.leads.map((l) => [l.id, l]));
  const name = (id: string | null) => (id ? leadsById.get(id)?.name : undefined) ?? "lead";

  // Atividades com prazo (o próprio administrador agendou): uma por atividade.
  const scheduledLeads = new Set<string>();
  const dueLeads = new Set<string>();
  for (const a of db.activities) {
    if (a.completedAt || !a.dueAt || a.type === "etapa" || a.type === "nota") continue;
    if (a.type === "follow_up" && a.leadId) scheduledLeads.add(a.leadId);
    const late = daysAgo(a.dueAt, today);
    if (late < 0 || !rules.kinds.activity_due) continue;
    if (a.type === "follow_up" && a.leadId) dueLeads.add(a.leadId);
    const who = a.leadId ? name(a.leadId) : a.projectId ? db.projects.find((p) => p.id === a.projectId)?.title : db.clients.find((c) => c.id === a.clientId)?.name;
    out.push({
      key: `act:${a.id}:${a.dueAt}`,
      kind: "activity_due",
      title: `${activityTypeMeta[a.type].label}${a.type === "follow_up" ? " agendado" : ""}${who ? `: ${who}` : ""}`,
      detail: `${a.description || "Sem descrição"} · ${late === 0 ? "para hoje" : `vencido há ${plural(late, "dia", "dias")}`}`,
      href: activityHref(a),
      urgent: late > 0,
      since: a.dueAt,
      leadId: a.leadId,
    });
  }

  // Propostas enviadas sem decisão, por lead (a mais antiga).
  const proposalByLead = new Map<string, Notice>();
  const looseProposals: Notice[] = [];
  for (const p of db.proposals) {
    if (p.status !== "enviada" || !p.sentAt || !rules.kinds.proposal_no_reply) continue;
    const lead = p.leadId ? leadsById.get(p.leadId) : undefined;
    const lastTouch = lead?.lastContactAt && lead.lastContactAt > p.sentAt ? lead.lastContactAt : p.sentAt;
    const quiet = daysAgo(lastTouch, today);
    if (quiet < Math.max(rules.proposalNoReplyDays, rules.minIntervalDays)) continue;
    const sentDays = daysAgo(p.sentAt, today);
    const notice: Notice = {
      key: `prop:${p.id}:${lastTouch}`,
      kind: "proposal_no_reply",
      title: `Proposta sem resposta: ${lead?.name ?? p.recipientName ?? p.title}`,
      detail: `Enviada há ${plural(sentDays, "dia", "dias")}${lastTouch !== p.sentAt ? `, último contato há ${plural(quiet, "dia", "dias")}` : ""}. Combine um retorno.`,
      href: `/propostas?id=${encodeURIComponent(p.id)}`,
      urgent: quiet >= rules.proposalNoReplyDays * 2,
      since: lastTouch,
      leadId: p.leadId,
    };
    if (p.leadId && !proposalByLead.has(p.leadId)) proposalByLead.set(p.leadId, notice);
    else if (!p.leadId) looseProposals.push(notice);
  }
  out.push(...looseProposals);

  // Leads em aberto: no máximo um aviso por lead, na ordem próxima ação → proposta → cadência.
  for (const lead of db.leads) {
    // Um follow-up agendado e vencido já lembra deste lead hoje.
    if (!OPEN_STAGES.includes(lead.stage) || dueLeads.has(lead.id)) continue;
    const href = `/leads?id=${encodeURIComponent(lead.id)}`;
    if (lead.nextActionAt) {
      const late = daysAgo(lead.nextActionAt, today);
      if (late >= 0) {
        if (rules.kinds.next_action)
          out.push({
            key: `next:${lead.id}:${lead.nextActionAt}`,
            kind: "next_action",
            title: `${lead.name}: ${lead.nextAction.trim() || "próxima ação"}`,
            detail: late === 0 ? "Próxima ação para hoje" : `Próxima ação vencida há ${plural(late, "dia", "dias")} (${formatShort(new Date(lead.nextActionAt))})`,
            href,
            urgent: late > 0,
            since: lead.nextActionAt,
            leadId: lead.id,
          });
        continue;
      }
    }
    const proposal = proposalByLead.get(lead.id);
    if (proposal) {
      out.push(proposal);
      continue;
    }
    // Próxima ação futura ou follow-up agendado: o administrador já planejou o próximo passo.
    if (lead.nextActionAt || scheduledLeads.has(lead.id) || !rules.kinds.lead_follow_up) continue;
    if (!lead.lastContactAt || !CADENCE_STAGES.includes(lead.stage as CadenceStage)) continue;
    const cadence = Math.max(rules.cadenceDays[lead.stage as CadenceStage], rules.minIntervalDays);
    const silent = daysAgo(lead.lastContactAt, today);
    if (silent < cadence) continue;
    const touches = touchesInStage(lead, db.activities);
    const stage = leadStageMeta[lead.stage].label;
    if (touches >= rules.maxTouches) {
      out.push({
        key: `limit:${lead.id}:${lead.stage}:${touches}`,
        kind: "lead_follow_up",
        title: `Limite de toques: ${lead.name}`,
        detail: `${plural(touches, "contato", "contatos")} em ${stage} sem avanço. Decida: outro canal, pausar com uma próxima ação futura ou marcar como perdido.`,
        href,
        urgent: false,
        since: lead.lastContactAt,
        leadId: lead.id,
      });
      continue;
    }
    out.push({
      key: `follow:${lead.id}:${lead.lastContactAt}`,
      kind: "lead_follow_up",
      title: `Retomar contato: ${lead.name}`,
      detail: `${plural(silent, "dia", "dias")} desde o último contato · ${stage} · toque ${touches + 1} de ${rules.maxTouches}`,
      href,
      urgent: silent >= cadence * 2,
      since: lead.lastContactAt,
      leadId: lead.id,
    });
  }

  if (rules.kinds.project_late) {
    for (const p of db.projects) {
      const d = projectDeadline(p, now);
      if (!d.overdue) continue;
      out.push({
        key: `proj:${p.id}:${p.dueDate}`,
        kind: "project_late",
        title: `Projeto atrasado: ${p.title}`,
        detail: `Prazo venceu há ${plural(-d.days, "dia", "dias")} (${formatShort(new Date(p.dueDate))}).`,
        href: `/projetos?id=${encodeURIComponent(p.id)}`,
        urgent: true,
        since: p.dueDate,
        leadId: null,
      });
    }
  }

  // Renovação do site no ar (Fase 2A): avisa 30 dias antes; urgente a 7 dias ou vencida. Nova data = novo aviso.
  if (rules.kinds.site_renewal) {
    for (const p of db.projects) {
      const days = daysToRenewal(p.site ?? null, now);
      if (days === null || days > SITE_RENEWAL_NOTICE_DAYS || !p.site?.renewsOn) continue;
      const when = formatCalendarDate(p.site.renewsOn);
      out.push({
        key: `site:${p.id}:${p.site.renewsOn}`,
        kind: "site_renewal",
        title: `Renovação do site: ${p.site.domain || p.title}`,
        detail: days < 0 ? `Venceu há ${plural(-days, "dia", "dias")} (${when}). Depois de renovar, atualize a data no projeto.` : days === 0 ? `Renova hoje (${when}).` : `Renova em ${plural(days, "dia", "dias")} (${when}).`,
        href: `/projetos?id=${encodeURIComponent(p.id)}`,
        urgent: days <= 7,
        since: new Date(Number(p.site.renewsOn.slice(0, 4)), Number(p.site.renewsOn.slice(5, 7)) - 1, Number(p.site.renewsOn.slice(8, 10)), 12).toISOString(),
        leadId: null,
      });
    }
  }

  if (rules.kinds.generation_failed) {
    const seen = new Set<string>();
    for (const f of generationFailures) {
      if (seen.has(f.leadId)) continue;
      seen.add(f.leadId);
      const detail = (f.error || f.phase || "A geração parou com erro.").replace(/\s+/g, " ").trim();
      out.push({
        key: `gen:${f.id}:${detail.slice(0, 80)}`,
        kind: "generation_failed",
        title: `Falha na geração: ${name(f.leadId)}`,
        detail: detail.length > 160 ? `${detail.slice(0, 157)}…` : detail,
        href: `/leads?id=${encodeURIComponent(f.leadId)}`,
        urgent: false,
        since: now.toISOString(),
        leadId: f.leadId,
      });
    }
  }

  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.since.localeCompare(b.since) || a.key.localeCompare(b.key));
}
